//! Downloading the offline package: only the exact files of the catalog stay.

mod common;

use std::{
    fs,
    path::{Path, PathBuf},
    sync::mpsc::{Receiver, channel},
    time::{Duration, Instant},
};

use common::{
    data_dir,
    http_server::{Delivery, HttpServer, Reply},
};
use readyomu_lib::{
    catalog::{Downloads, Package, PackageError, PackageFile, Progress, Stage},
    net,
};
use sha2::{Digest, Sha256};

const MODEL: &[u8] = &[7; 200_000];
const WORDS: &[u8] = b"the words of the model";

fn sha256(bytes: &[u8]) -> String {
    let hash = Sha256::digest(bytes);
    hash.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn file(server: &HttpServer, name: &'static str, content: &[u8]) -> PackageFile {
    PackageFile {
        name,
        url: server.url(&format!("/{name}")),
        size: content.len() as u64,
        sha256: sha256(content),
        license: "CC-BY-4.0",
    }
}

/// A server with a package of two files and the folder it is downloaded to.
struct Setup {
    server: HttpServer,
    downloads: Downloads,
    package: Package,
    dir: PathBuf,
}

impl Setup {
    fn new(test: &str) -> Self {
        let client = net::builder().build().unwrap();
        Self::with_client(test, client)
    }

    fn with_client(test: &str, client: reqwest::Client) -> Self {
        let server = HttpServer::start();
        server.serve("/model.bin", Reply::ok(MODEL));
        server.serve("/words.json", Reply::ok(WORDS));
        let files = vec![
            file(&server, "words.json", WORDS),
            file(&server, "model.bin", MODEL),
        ];
        let id = "en-pt";
        let package = Package { id, files };
        let downloads = Downloads::new(client, &data_dir(test));
        let dir = downloads.dir(&package);
        Self {
            server,
            downloads,
            package,
            dir,
        }
    }

    fn start(&self) -> Result<Receiver<Progress>, PackageError> {
        let (sender, progress) = channel();
        self.downloads.start(self.package.clone(), move |step| {
            let _ = sender.send(step);
        })?;
        Ok(progress)
    }

    /// Downloads to the end and says how it went.
    fn download(&self) -> Stage {
        last(&self.start().expect("nothing else is running")).stage
    }

    fn content(&self, name: &str) -> Option<Vec<u8>> {
        fs::read(self.dir.join(name)).ok()
    }
}

/// The last progress of a download, within a time no test comes close to.
fn last(progress: &Receiver<Progress>) -> Progress {
    loop {
        let step = progress
            .recv_timeout(Duration::from_secs(20))
            .expect("the download ends");
        if step.stage != Stage::Downloading {
            return step;
        }
    }
}

/// Waits for the server to have been asked for `path`.
fn wait_for(server: &HttpServer, path: &str) {
    let start = Instant::now();
    while !server.paths().iter().any(|asked| asked == path) {
        assert!(
            start.elapsed() < Duration::from_secs(20),
            "{path} was never asked for"
        );
        std::thread::sleep(Duration::from_millis(5));
    }
}

/// The names of the files in `dir`, in order.
fn names(dir: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut names: Vec<_> = entries
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

#[test]
fn a_package_is_downloaded_whole() {
    let setup = Setup::new("package_whole");
    assert!(!setup.downloads.installed(&setup.package));

    let progress = setup.start().unwrap();
    let end = last(&progress);

    assert_eq!(end.stage, Stage::Installed);
    assert_eq!(end.package, "en-pt");
    assert_eq!(
        (end.done, end.total),
        (setup.package.size(), setup.package.size())
    );
    assert_eq!(setup.content("model.bin").as_deref(), Some(MODEL));
    assert_eq!(setup.content("words.json").as_deref(), Some(WORDS));
    assert_eq!(names(&setup.dir), ["model.bin", "words.json"]);
    assert!(setup.downloads.installed(&setup.package));
    assert_eq!(setup.downloads.current(), None);
}

#[test]
fn the_progress_only_grows() {
    let setup = Setup::new("package_progress");
    let progress = setup.start().unwrap();
    let steps: Vec<Progress> = progress.iter().collect();
    assert_eq!(steps.last().unwrap().stage, Stage::Installed);
    assert!(steps.iter().any(|step| step.stage == Stage::Downloading));
    assert!(steps.is_sorted_by_key(|step| step.done));
    // One notice per percent at most, and not one per piece that arrives.
    assert!(steps.len() <= 102, "{} notices", steps.len());
}

#[test]
fn the_app_says_who_it_is() {
    let setup = Setup::new("package_user_agent");
    setup.download();
    let received = setup.server.received();
    let agents: Vec<_> = received
        .iter()
        .map(|one| one.headers["user-agent"].as_str())
        .collect();
    let expected = concat!("ReadYomu/", env!("CARGO_PKG_VERSION"));
    assert_eq!(agents, [expected, expected]);
}

#[test]
fn a_file_with_another_content_is_refused() {
    let setup = Setup::new("package_wrong_hash");
    let mut other = MODEL.to_vec();
    other[100] = 0;
    setup.server.serve("/model.bin", Reply::ok(other));
    assert_eq!(setup.download(), Stage::Failed(PackageError::Corrupted));
    assert_eq!(names(&setup.dir), ["words.json"]);
    assert!(!setup.downloads.installed(&setup.package));
}

#[test]
fn a_file_of_another_size_is_refused() {
    let longer = [MODEL, b"more"].concat();
    let shorter = &MODEL[..MODEL.len() - 1];
    for (test, body) in [
        ("package_longer", &longer[..]),
        ("package_shorter", shorter),
    ] {
        for delivery in [Delivery::Whole, Delivery::Unsized] {
            let setup = Setup::new(test);
            let reply = Reply::ok(body).delivered(delivery);
            setup.server.serve("/model.bin", reply);
            assert_eq!(
                setup.download(),
                Stage::Failed(PackageError::Corrupted),
                "{test}"
            );
            assert_eq!(names(&setup.dir), ["words.json"], "{test}");
        }
    }
}

#[test]
fn a_file_that_never_ends_is_refused_once_it_is_too_long() {
    let setup = Setup::new("package_endless");
    // It stays open after more than the size of the file: only the limit ends it.
    let body = [MODEL, MODEL].concat();
    let more = Delivery::Endless(MODEL.len() + 1000);
    let reply = Reply::ok(body).delivered(more);
    setup.server.serve("/model.bin", reply);
    let start = Instant::now();
    assert_eq!(setup.download(), Stage::Failed(PackageError::Corrupted));
    assert!(start.elapsed() < Duration::from_secs(10));
    assert_eq!(names(&setup.dir), ["words.json"]);
}

#[test]
fn a_connection_that_falls_leaves_no_piece() {
    let setup = Setup::new("package_cut");
    let reply = Reply::ok(MODEL).delivered(Delivery::Cut(100_000));
    setup.server.serve("/model.bin", reply);
    assert_eq!(setup.download(), Stage::Failed(PackageError::Network));
    assert_eq!(setup.server.paths(), ["/words.json", "/model.bin"]);
    assert_eq!(names(&setup.dir), ["words.json"]);
}

#[test]
fn an_answer_that_is_not_the_file_is_a_network_failure() {
    for status in [404, 429, 500] {
        let setup = Setup::new("package_status");
        // Even with the right content, the server said it is not the file.
        setup.server.serve("/words.json", Reply::new(status, WORDS));
        assert_eq!(
            setup.download(),
            Stage::Failed(PackageError::Network),
            "{status}"
        );
        assert_eq!(setup.server.paths(), ["/words.json"], "{status}");
        assert_eq!(names(&setup.dir), [""; 0], "{status}");
    }
}

#[test]
fn an_address_without_https_is_never_reached() {
    let setup = Setup::with_client("package_https", net::client().unwrap());
    assert_eq!(setup.download(), Stage::Failed(PackageError::Network));
    assert_eq!(setup.server.paths(), [""; 0]);
}

#[test]
fn cancelling_stops_a_silent_download_and_leaves_no_piece() {
    let setup = Setup::new("package_cancel");
    let reply = Reply::ok(MODEL).delivered(Delivery::Silent(100_000));
    setup.server.serve("/model.bin", reply);
    let progress = setup.start().unwrap();
    wait_for(&setup.server, "/model.bin");

    let start = Instant::now();
    setup.downloads.cancel();
    assert_eq!(last(&progress).stage, Stage::Cancelled);
    assert!(start.elapsed() < Duration::from_secs(5));
    assert_eq!(names(&setup.dir), ["words.json"]);

    // It can start again.
    setup.server.serve("/model.bin", Reply::ok(MODEL));
    assert_eq!(setup.download(), Stage::Installed);
}

#[test]
fn cancelling_with_nothing_running_does_not_stop_the_next() {
    let setup = Setup::new("package_cancel_idle");
    setup.downloads.cancel();
    assert_eq!(setup.download(), Stage::Installed);
}

#[test]
fn a_second_download_is_refused_and_the_first_goes_on() {
    let setup = Setup::new("package_busy");
    let reply = Reply::ok(MODEL).delivered(Delivery::Silent(100_000));
    setup.server.serve("/model.bin", reply);
    let progress = setup.start().unwrap();
    wait_for(&setup.server, "/model.bin");

    assert_eq!(setup.start().err(), Some(PackageError::Busy));
    assert_eq!(
        setup.downloads.remove(&setup.package),
        Err(PackageError::Busy)
    );
    let current = setup.downloads.current().expect("the first is running");
    assert_eq!(
        (current.package, current.stage),
        ("en-pt", Stage::Downloading)
    );

    setup.downloads.cancel();
    assert_eq!(last(&progress).stage, Stage::Cancelled);
    assert_eq!(setup.downloads.current(), None);
}

#[test]
fn a_file_already_there_is_not_downloaded_again() {
    let setup = Setup::new("package_again");
    setup.server.serve("/model.bin", Reply::new(500, ""));
    assert_eq!(setup.download(), Stage::Failed(PackageError::Network));

    setup.server.serve("/model.bin", Reply::ok(MODEL));
    assert_eq!(setup.download(), Stage::Installed);
    assert_eq!(
        setup.server.paths(),
        ["/words.json", "/model.bin", "/model.bin"]
    );
}

#[test]
fn a_file_damaged_on_the_disk_is_downloaded_again() {
    let setup = Setup::new("package_damaged");
    assert_eq!(setup.download(), Stage::Installed);
    let path = setup.dir.join("words.json");
    fs::write(&path, vec![0; WORDS.len()]).unwrap();
    assert_eq!(setup.download(), Stage::Installed);
    assert_eq!(setup.content("words.json").as_deref(), Some(WORDS));

    // One cut short is noticed without reading it.
    fs::write(&path, b"the").unwrap();
    assert!(!setup.downloads.installed(&setup.package));
}

#[test]
fn a_folder_that_cannot_be_created_is_a_disk_failure() {
    let setup = Setup::new("package_disk");
    fs::create_dir_all(setup.dir.parent().unwrap()).unwrap();
    fs::write(&setup.dir, "a file in its place").unwrap();
    assert_eq!(setup.download(), Stage::Failed(PackageError::Disk));
}

#[test]
fn a_removed_package_leaves_nothing_behind() {
    let setup = Setup::new("package_remove");
    assert_eq!(setup.download(), Stage::Installed);
    let neighbour = setup.dir.parent().unwrap().join("other");
    fs::create_dir_all(&neighbour).unwrap();

    assert_eq!(setup.downloads.remove(&setup.package), Ok(()));
    assert!(!setup.dir.exists());
    assert!(!setup.downloads.installed(&setup.package));
    assert!(neighbour.exists());
    // Removing what is not there is fine.
    assert_eq!(setup.downloads.remove(&setup.package), Ok(()));
}

/// What an app closed halfway leaves behind, also of a file the catalog no longer has.
fn leave_pieces(setup: &Setup) {
    fs::create_dir_all(&setup.dir).unwrap();
    fs::write(setup.dir.join("model.bin.part"), b"half").unwrap();
    fs::write(setup.dir.join("old.bin.part"), b"half").unwrap();
}

#[test]
fn opening_the_app_deletes_what_a_closed_one_left() {
    let setup = Setup::new("package_left_open");
    assert_eq!(setup.download(), Stage::Installed);
    leave_pieces(&setup);
    let root = setup.dir.parent().unwrap();
    let downloads = Downloads::new(net::client().unwrap(), root);
    assert_eq!(names(&setup.dir), ["model.bin", "words.json"]);
    assert!(downloads.installed(&setup.package));
}

#[test]
fn downloading_again_deletes_what_a_closed_app_left() {
    let setup = Setup::new("package_left_again");
    leave_pieces(&setup);
    assert_eq!(setup.download(), Stage::Installed);
    assert_eq!(names(&setup.dir), ["model.bin", "words.json"]);
}

#[test]
fn removing_a_package_takes_the_pieces_too() {
    let setup = Setup::new("package_left_remove");
    leave_pieces(&setup);
    assert_eq!(setup.downloads.remove(&setup.package), Ok(()));
    assert!(!setup.dir.exists());
}

/// Windows does not delete a file that is open. The package must not end up in half.
#[cfg(windows)]
#[test]
fn a_package_in_use_is_kept_whole() {
    use std::os::windows::fs::OpenOptionsExt;

    let setup = Setup::new("package_in_use");
    assert_eq!(setup.download(), Stage::Installed);
    let mut open = fs::OpenOptions::new();
    // As a native library opens it: others may read, not delete.
    let open = open.read(true).share_mode(1);
    let file = open.open(setup.dir.join("words.json")).unwrap();
    let refused = setup.downloads.remove(&setup.package);
    assert_eq!(refused, Err(PackageError::Busy));
    assert!(setup.downloads.installed(&setup.package));

    drop(file);
    assert_eq!(setup.downloads.remove(&setup.package), Ok(()));
    assert!(!setup.dir.exists());
}

#[test]
fn a_removal_the_app_did_not_finish_ends_when_it_opens() {
    let setup = Setup::new("package_half_removed");
    let root = setup.dir.parent().unwrap();
    let left = root.join("en-pt.removed");
    fs::create_dir_all(&left).unwrap();
    fs::write(left.join("model.bin"), MODEL).unwrap();
    Downloads::new(net::client().unwrap(), root);
    assert!(!left.exists());
}

#[test]
fn the_error_codes_never_change() {
    for (error, code) in [
        (PackageError::Network, "package_network"),
        (PackageError::Disk, "package_disk"),
        (PackageError::Corrupted, "package_corrupted"),
        (PackageError::Busy, "package_busy"),
    ] {
        assert_eq!(error.code(), code);
    }
}

#[test]
fn without_a_client_nothing_is_downloaded_and_the_rest_works() {
    let setup = Setup::new("package_no_client");
    assert_eq!(setup.download(), Stage::Installed);
    let downloads = Downloads::new(None, setup.dir.parent().unwrap());
    assert!(downloads.installed(&setup.package));
    let refused = downloads.start(setup.package.clone(), |_| {});
    assert_eq!(refused, Err(PackageError::Network));
    assert_eq!(downloads.current(), None);
    assert_eq!(downloads.remove(&setup.package), Ok(()));
}
