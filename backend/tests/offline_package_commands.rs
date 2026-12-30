//! The commands that download and remove the package of the offline translator.

mod common;

use std::{
    path::PathBuf,
    sync::{
        Arc,
        mpsc::{Receiver, channel},
    },
    thread,
    time::Duration,
};

use common::{
    LOCAL_URL, TestApp, data_dir,
    http_server::{Delivery, HttpServer, Reply},
    invoke_on,
    translators::Fakes,
};
use readyomu_lib::{
    catalog::{DICTIONARY_FILE, Downloads, Package, PackageFile, offline_packages},
    engines::{OfflineSource, PackagedEngine},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tauri::Listener;

const WAIT: Duration = Duration::from_secs(20);
const MODEL: &[u8] = &[7; 50_000];

struct Setup {
    server: HttpServer,
    fakes: Fakes,
    app: TestApp,
    events: Receiver<Value>,
    folder: PathBuf,
}

fn package(server: &HttpServer) -> Package {
    let hash = Sha256::digest(MODEL);
    let file = PackageFile {
        name: "model.bin",
        url: server.url("/model.bin"),
        size: MODEL.len() as u64,
        sha256: hash.iter().map(|byte| format!("{byte:02x}")).collect(),
        license: "CC-BY-4.0",
    };
    Package {
        id: "en-pt",
        files: vec![file],
    }
}

impl Setup {
    fn new(test: &str) -> Self {
        let server = HttpServer::start();
        server.serve("/model.bin", Reply::ok(MODEL));
        let dir = data_dir(test);
        let fakes = Fakes::default();
        let app = fakes.app_with_package(&dir, package(&server));
        let (sender, events) = channel();
        app.main().listen("offline-download", move |event| {
            let _ = sender.send(serde_json::from_str(event.payload()).unwrap());
        });
        let folder = dir.join("offline").join("en-pt");
        Self {
            server,
            fakes,
            app,
            events,
            folder,
        }
    }

    fn download(&self) -> Result<Value, Value> {
        self.app
            .invoke("download_offline_package", json!({ "id": "en-pt" }))
    }

    fn remove(&self) -> Result<Value, Value> {
        self.app
            .invoke("remove_offline_package", json!({ "id": "en-pt" }))
    }

    fn list(&self) -> Value {
        self.app.invoke("list_offline_packages", json!({})).unwrap()
    }

    /// Waits for the last event of a download.
    fn end(&self) -> Value {
        loop {
            let event = self.events.recv_timeout(WAIT).expect("the download ends");
            if event["stage"] != "downloading" {
                return event;
            }
        }
    }
}

fn hi() -> Value {
    json!({ "text": "Hi.", "from": "en", "to": "pt-BR", "kind": "sentence" })
}

fn info(installed: bool, progress: Value) -> Value {
    json!([{
        "id": "en-pt",
        "size": MODEL.len(),
        "available": true,
        "installed": installed,
        "missing": if installed { 0 } else { MODEL.len() },
        "dictionary": false,
        "progress": progress
    }])
}

#[test]
fn the_package_is_downloaded_used_and_removed() {
    let setup = Setup::new("package-commands");
    assert_eq!(setup.list(), info(false, Value::Null));
    let missing = Err(json!({ "code": "translation_model_missing" }));
    assert_eq!(setup.app.invoke("translate", hi()), missing);

    setup.download().unwrap();
    let end = json!({
        "id": "en-pt",
        "done": MODEL.len(),
        "total": MODEL.len(),
        "stage": "installed",
        "code": null
    });
    assert_eq!(setup.end(), end);
    assert_eq!(setup.list(), info(true, Value::Null));
    assert_eq!(
        setup.app.invoke("translate", hi()).unwrap()["text"],
        "<Hi.>"
    );

    setup.remove().unwrap();
    assert!(!setup.folder.exists());
    assert_eq!(setup.list(), info(false, Value::Null));
    assert_eq!(setup.app.invoke("translate", hi()), missing);
}

#[test]
fn a_failed_download_says_why() {
    let setup = Setup::new("package-commands-failed");
    setup.server.serve("/model.bin", Reply::new(500, ""));
    setup.download().unwrap();
    let end = setup.end();
    assert_eq!(
        (&end["stage"], &end["code"]),
        (&json!("failed"), &json!("package_network"))
    );
}

#[test]
fn a_running_download_is_seen_and_can_be_cancelled() {
    let setup = Setup::new("package-commands-cancel");
    let reply = Reply::ok(MODEL).delivered(Delivery::Silent(MODEL.len() / 2));
    setup.server.serve("/model.bin", reply);
    setup.download().unwrap();
    let half = MODEL.len() / 2;
    while setup.events.recv_timeout(WAIT).unwrap()["done"] != json!(half) {}

    // A window that opens the settings again finds it.
    let progress = json!({ "done": half, "total": MODEL.len() });
    assert_eq!(setup.list(), info(false, progress));
    let busy = Err(json!({ "code": "package_busy" }));
    assert_eq!(setup.download(), busy);
    assert_eq!(setup.remove(), busy);

    setup
        .app
        .invoke("cancel_offline_download", json!({}))
        .unwrap();
    assert_eq!(setup.end()["stage"], "cancelled");
    assert_eq!(setup.list(), info(false, Value::Null));
}

#[test]
fn removing_waits_for_the_translation_that_is_running() {
    let setup = Setup::new("package-commands-remove");
    setup.download().unwrap();
    setup.end();
    let (began, go) = setup.fakes.hold();
    let main = setup.app.main();
    let asking = thread::spawn(move || invoke_on(LOCAL_URL, &main, "translate", hi()));
    began.recv_timeout(WAIT).unwrap();

    let main = setup.app.main();
    let body = json!({ "id": "en-pt" });
    let removing =
        thread::spawn(move || invoke_on(LOCAL_URL, &main, "remove_offline_package", body));
    thread::sleep(Duration::from_millis(300));
    assert!(setup.folder.join("model.bin").exists(), "still in use");
    go.send(()).unwrap();

    assert_eq!(asking.join().unwrap().unwrap()["text"], "<Hi.>");
    assert_eq!(removing.join().unwrap(), Ok(Value::Null));
    assert!(!setup.folder.exists());
}

#[test]
fn an_unknown_package_is_refused() {
    let setup = Setup::new("package-commands-unknown");
    let unknown = Err(json!({ "code": "package_not_found" }));
    for id in ["other", "", "../en-pt"] {
        for command in ["download_offline_package", "remove_offline_package"] {
            assert_eq!(
                setup.app.invoke(command, json!({ "id": id })),
                unknown,
                "{id}"
            );
        }
    }
    assert_eq!(setup.server.paths(), [""; 0]);
}

/// The model is of no use without the engine: the app says so instead of downloading.
#[test]
fn a_package_without_its_engine_cannot_be_downloaded() {
    let server = HttpServer::start();
    let dir = data_dir("package-commands-no-engine");
    let app = Fakes::without_engine().app_with_package(&dir, package(&server));
    let list = app.invoke("list_offline_packages", json!({})).unwrap();
    assert_eq!(list[0]["available"], false);
    let translators = app.invoke("list_translators", json!({})).unwrap();
    assert_eq!(translators[0]["state"], "unavailable");

    let missing = Err(json!({ "code": "translation_engine_missing" }));
    let refused = app.invoke("download_offline_package", json!({ "id": "en-pt" }));
    assert_eq!(refused, missing);
    assert_eq!(app.invoke("translate", hi()), missing);
    assert_eq!(server.paths(), [""; 0]);
    // What another version of the app left can still go away.
    let removed = app.invoke("remove_offline_package", json!({ "id": "en-pt" }));
    assert_eq!(removed, Ok(Value::Null));
}

/// The commit, so that a change in the repository never changes what the app downloads.
const HOME: &str = "https://huggingface.co/EduardoVinicius/readyomu-offline-translation/resolve/53a3236cb2bd9703e10dd98dda3e1d08c44fbfb4/en-pt/";

#[test]
fn the_real_catalog_is_fixed() {
    let packages = offline_packages();
    assert_eq!(packages.len(), 1);
    let package = &packages[0];
    assert_eq!((package.id, package.size()), ("en-pt", 238_316_409));
    let names: Vec<_> = package.files.iter().map(|file| file.name).collect();
    let expected = [
        "config.json",
        "model.bin",
        "shared_vocabulary.json",
        "source.spm",
        "target.spm",
    ];
    assert_eq!(names, expected);
    for file in &package.files {
        assert_eq!(file.sha256.len(), 64);
        assert!(
            file.sha256
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        );
        assert_eq!(file.url, format!("{HOME}{}", file.name));
        assert_eq!(file.license, "CC-BY-4.0");
    }
}

/// Who downloaded the package before it had a dictionary.
#[test]
fn a_package_without_its_dictionary_translates_and_gets_only_the_dictionary() {
    let server = HttpServer::start();
    let words = b"words";
    server.serve("/model.bin", Reply::ok(MODEL));
    server.serve("/dictionary", Reply::ok(words));
    let mut whole = package(&server);
    whole.files.push(PackageFile {
        name: DICTIONARY_FILE,
        url: server.url("/dictionary"),
        size: words.len() as u64,
        sha256: Sha256::digest(words)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect(),
        license: "CC BY-SA 4.0",
    });
    let dir = data_dir("package-commands-dictionary");
    let folder = dir.join("offline").join("en-pt");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("model.bin"), MODEL).unwrap();
    let app = Fakes::default().app_with_package(&dir, whole);
    let (sender, events) = channel();
    app.main().listen("offline-download", move |event| {
        let _ = sender.send(serde_json::from_str::<Value>(event.payload()).unwrap());
    });

    let list = || app.invoke("list_offline_packages", json!({})).unwrap()[0].clone();
    assert_eq!(
        (list()["installed"].clone(), list()["missing"].clone()),
        (json!(false), json!(5))
    );
    assert_eq!(list()["dictionary"], true);
    assert_eq!(app.invoke("translate", hi()).unwrap()["text"], "<Hi.>");

    app.invoke("download_offline_package", json!({ "id": "en-pt" }))
        .unwrap();
    while events.recv_timeout(WAIT).expect("the download ends")["stage"] != "installed" {}
    assert_eq!(server.paths(), ["/dictionary"]);
    assert_eq!(
        (list()["installed"].clone(), list()["missing"].clone()),
        (json!(true), json!(0))
    );
}

#[test]
fn the_packaged_engine_needs_only_the_model() {
    let server = HttpServer::start();
    let mut whole = package(&server);
    whole.files.push(PackageFile {
        name: DICTIONARY_FILE,
        ..whole.files[0].clone()
    });
    let dir = data_dir("package-engine-dictionary");
    std::fs::create_dir_all(dir.join("en-pt")).unwrap();
    std::fs::write(dir.join("en-pt").join("model.bin"), MODEL).unwrap();
    let engine = PackagedEngine {
        library: dir.join("engine"),
        downloads: Arc::new(Downloads::new(None, &dir)),
        package: whole,
    };
    assert!(engine.installed());
    std::fs::remove_file(dir.join("en-pt").join("model.bin")).unwrap();
    assert!(!engine.installed());
}
