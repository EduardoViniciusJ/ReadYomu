//! The real engine and the real model, from the download to the removal. It needs both,
//! so it runs only on demand, with absolute paths in the environment variables:
//! `cargo test -p readyomu --test offline_real -- --ignored --nocapture`.

mod common;

use std::{
    env, fs,
    path::PathBuf,
    sync::{Arc, mpsc::channel},
    thread,
    time::{Duration, Instant},
};

use common::{
    data_dir,
    http_server::{HttpServer, Reply},
};
use readyomu_lib::{
    catalog::{Downloads, Stage, offline_packages},
    engines::{OfflineTranslator, PackagedEngine},
    net,
};
use readyomu_translation::{Request, TextKind, TranslationError, Translator};

const WAIT: Duration = Duration::from_secs(120);

fn path_from(variable: &str) -> PathBuf {
    env::var_os(variable).map_or_else(|| panic!("set {variable}"), PathBuf::from)
}

fn translate(translator: &OfflineTranslator, text: &str) -> Result<String, TranslationError> {
    let request = Request {
        text,
        from: Some("en"),
        to: "pt-BR",
        kind: TextKind::Sentence,
    };
    let start = Instant::now();
    let answer = translator.translate(&request).map(|one| one.text);
    println!("{} ms: {text} -> {answer:?}", start.elapsed().as_millis());
    answer
}

#[test]
#[ignore = "needs the native library and the model"]
fn the_package_of_the_catalog_translates_and_goes_away_whole() {
    let (library, model) = (path_from("OPUS_CT2_LIBRARY"), path_from("OPUS_CT2_MODEL"));
    let server = HttpServer::start();
    let mut package = offline_packages().remove(0);
    for file in &mut package.files {
        let path = format!("/{}", file.name);
        server.serve(&path, Reply::ok(fs::read(model.join(file.name)).unwrap()));
        file.url = server.url(&path);
    }
    let client = net::builder().build().unwrap();
    let downloads = Arc::new(Downloads::new(client, &data_dir("offline-real")));
    let engine = PackagedEngine {
        library,
        downloads: downloads.clone(),
        package: package.clone(),
    };
    let translator = OfflineTranslator::new(engine, Duration::from_secs(600));

    // Twice: while it translates and while it loads.
    for loaded in [true, false] {
        let hello = translate(&translator, "Hello world");
        assert_eq!(hello, Err(TranslationError::ModelMissing));
        let (sender, stages) = channel();
        downloads
            .start(package.clone(), move |progress| {
                let _ = sender.send(progress.stage);
            })
            .unwrap();
        while stages.recv_timeout(WAIT).unwrap() == Stage::Downloading {}
        // The sizes and the hashes of the catalog are the ones of the real files.
        assert!(downloads.installed(&package));
        if loaded {
            let hello = translate(&translator, "Hello world")
                .unwrap()
                .to_lowercase();
            assert!(hello.contains("olá"), "{hello}");
        }

        let running = translator.clone();
        let asking = thread::spawn(move || {
            translate(
                &running,
                "The old man watched the rain fall over the village.",
            )
        });
        thread::sleep(Duration::from_millis(60));
        let start = Instant::now();
        let removed = translator.while_unloaded(WAIT, || downloads.remove(&package));
        println!("removed after {} ms", start.elapsed().as_millis());
        assert_eq!(removed, Some(Ok(())));
        assert!(asking.join().unwrap().unwrap().contains("chuva"));
        assert!(!downloads.dir(&package).exists());
    }
}
