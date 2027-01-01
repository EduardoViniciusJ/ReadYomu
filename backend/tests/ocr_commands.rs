//! The commands of the scanned pages, called the way the window calls them.

mod common;
#[path = "../../crates/formats/tests/sample_pdf/mod.rs"]
mod sample_pdf;

use std::{
    fs,
    path::{Path, PathBuf},
    sync::mpsc::{Receiver, channel},
    time::{Duration, Instant},
};

use common::{
    LOCAL_URL, TestApp, assert_denied_by_acl, data_dir,
    ocr::{FakeOcr, sentence},
};
use readyomu_lib::{
    import::{import_file, library_dir},
    store::{Database, OcrJob, Store},
};
use sample_pdf::{Page, Pdf};
use serde_json::{Value, json};
use tauri::{Listener, Manager};

const WAIT: Duration = Duration::from_secs(20);

fn scanned() -> Pdf {
    Pdf::pages(vec![Page::Scanned, Page::Scanned, Page::Scanned])
}

/// Adds a book without the queue of the imports.
fn add(app: &TestApp, data: &Path, name: &str, bytes: &[u8]) -> String {
    let database = app.0.state::<Database>();
    add_to(database.inner().store().unwrap(), data, name, bytes)
}

fn add_to(store: &Store, data: &Path, name: &str, bytes: &[u8]) -> String {
    let source = data.with_extension(name);
    fs::write(&source, bytes).unwrap();
    let readers = readyomu_formats::readers(&sample_pdf::pdfium_dir());
    let imported = import_file(store, &library_dir(data), &readers, &source);
    imported.expect("imported").book_id().to_owned()
}

fn data_folder(test: &str) -> PathBuf {
    Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("ocr-commands-{test}"))
}

fn start_with(test: &str, engine: &FakeOcr) -> (TestApp, String) {
    let data = data_dir(&format!("ocr-commands-{test}"));
    let app = engine.app(&data);
    let book = add(&app, &data, "livro.pdf", &scanned().bytes());
    (app, book)
}

fn call(app: &TestApp, command: &str, book: &str) -> Result<Value, Value> {
    app.invoke(command, json!({ "bookId": book }))
}

/// The state, once it is `wanted`.
#[track_caller]
fn wait_for(app: &TestApp, book: &str, wanted: &str) -> Value {
    let started = Instant::now();
    loop {
        let status = call(app, "get_ocr_status", book);
        if status
            .as_ref()
            .is_ok_and(|status| status["state"] == wanted)
        {
            return status.unwrap();
        }
        assert!(started.elapsed() < WAIT, "waiting for {wanted}: {status:?}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn store(app: &TestApp) -> &Store {
    app.0.state::<Database>().inner().store().unwrap()
}

/// Waits until the search in the book finds `query`.
#[track_caller]
fn wait_for_text(app: &TestApp, book: &str, query: &str) {
    let started = Instant::now();
    loop {
        let found = app.invoke("search_book", json!({ "bookId": book, "query": query }));
        if found.is_ok_and(|found| found["hits"][0].is_object()) {
            return;
        }
        assert!(started.elapsed() < WAIT, "{query} was not found");
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn events(app: &TestApp) -> Receiver<Value> {
    let (sender, receiver) = channel();
    app.main().listen("ocr-progress", move |event| {
        let _ = sender.send(serde_json::from_str(event.payload()).unwrap());
    });
    receiver
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

#[test]
fn reads_a_book_and_gives_its_words_to_the_page() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let (app, book) = start_with("read", &engine);
    let events = events(&app);
    assert_eq!(
        call(&app, "get_ocr_status", &book),
        Ok(json!({
            "bookId": book, "state": "unread", "done": 0, "total": 3, "failed": 0,
            "language": null, "standIn": null, "code": null
        }))
    );
    let page = |page: u32| app.invoke("get_ocr_page", json!({ "bookId": book, "page": page }));
    assert_eq!(page(0), Ok(Value::Null));

    call(&app, "start_ocr", &book).expect("starts");
    let done = wait_for(&app, &book, "finished");
    assert_eq!((&done["done"], &done["failed"]), (&json!(3), &json!(0)));
    assert_eq!(done["language"], "pt-BR");

    let words = page(1).unwrap();
    assert_eq!(
        (&words["width"], &words["height"]),
        (&json!(100), &json!(200))
    );
    let first = json!({ "text": "Isto", "space": true, "x": 0.0, "y": 5.0, "w": 1.0, "h": 2.0 });
    assert_eq!(words["lines"][0][0], first);
    let found = app.invoke(
        "search_book",
        json!({ "bookId": book, "query": "chamada dois" }),
    );
    assert_eq!(found.unwrap()["hits"][0]["locator"]["segment"], 2);

    let heard: Vec<Value> = events.try_iter().collect();
    let done: Vec<&Value> = heard.iter().map(|event| &event["done"]).collect();
    for count in 1..=3 {
        assert!(done.contains(&&json!(count)), "{done:?}");
    }
    assert_eq!(heard.last().unwrap()["state"], "finished");
    assert!(heard.iter().all(|event| event["bookId"] == book));
}

#[test]
fn cancels_between_pages_and_goes_on_only_when_asked() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let (app, book) = start_with("cancel", &engine);
    // The language is known: no page is read to find it out.
    let language = json!({ "bookId": book, "language": "pt" });
    app.invoke("set_book_language", language).unwrap();
    let (began, go) = engine.hold();
    call(&app, "start_ocr", &book).expect("starts");
    began.recv_timeout(WAIT).expect("the first page began");
    call(&app, "cancel_ocr", &book).expect("cancels");
    go.send(()).unwrap();
    let stopped = wait_for(&app, &book, "stopped");
    assert_eq!(
        (&stopped["done"], &stopped["total"]),
        (&json!(1), &json!(3))
    );
    assert_eq!(engine.take_calls().len(), 1);

    call(&app, "start_ocr", &book).expect("goes on");
    wait_for(&app, &book, "finished");
    let pages: Vec<u32> = engine.take_calls().iter().map(|call| call.0).collect();
    assert_eq!(pages, [1, 2]);
}

#[test]
fn a_book_waits_for_the_one_before() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let data = data_dir("ocr-commands-queue");
    let app = engine.app(&data);
    let first = add(&app, &data, "um.pdf", &scanned().bytes());
    let pages = vec![Page::Scanned, Page::Scanned];
    let second = add(&app, &data, "dois.pdf", &Pdf::pages(pages).bytes());
    let (began, go) = engine.hold();
    call(&app, "start_ocr", &first).expect("starts");
    began.recv_timeout(WAIT).expect("the first book began");
    call(&app, "start_ocr", &second).expect("is queued");
    assert_eq!(
        call(&app, "get_ocr_status", &first).unwrap()["state"],
        "reading"
    );
    assert_eq!(
        call(&app, "get_ocr_status", &second).unwrap()["state"],
        "queued"
    );
    go.send(()).unwrap();
    wait_for(&app, &first, "finished");
    wait_for(&app, &second, "finished");
}

/// Closing the app is not cancelling.
#[test]
fn what_was_left_goes_on_when_the_app_opens_but_not_what_was_cancelled() {
    let data = data_dir("ocr-commands-reopen");
    let idle = FakeOcr::with(&["pt-BR"]);
    let app = idle.app(&data);
    let left = add(&app, &data, "um.pdf", &scanned().bytes());
    let pages = vec![Page::Scanned, Page::Scanned];
    let cancelled = add(&app, &data, "dois.pdf", &Pdf::pages(pages).bytes());
    let database = app.0.state::<Database>();
    let ocr = &database.inner().store().unwrap().ocr;
    for (book, stopped) in [(&left, false), (&cancelled, true)] {
        let language = "pt-BR".into();
        let job = OcrJob {
            language,
            stopped,
            choice: None,
        };
        ocr.set_job(book, &job).unwrap();
    }
    drop(app);

    let app = FakeOcr::with(&["pt-BR"]).app(&data);
    wait_for(&app, &left, "finished");
    assert_eq!(wait_for(&app, &cancelled, "stopped")["done"], 0);
}

/// It was in the library before there was OCR: only the button starts it.
#[test]
fn an_old_scanned_book_waits_for_the_button() {
    let data = data_dir("ocr-commands-old");
    // No app yet: it would read the second book itself.
    let store = Store::open(&data).unwrap();
    let old = add_to(&store, &data, "velho.pdf", &scanned().bytes());
    let pages = vec![Page::Scanned, Page::Scanned];
    let left = add_to(&store, &data, "meio.pdf", &Pdf::pages(pages).bytes());
    let job = OcrJob {
        language: "pt-BR".into(),
        stopped: false,
        choice: None,
    };
    store.ocr.set_job(&left, &job).unwrap();
    drop(store);

    let engine = FakeOcr::with(&["pt-BR"]);
    let app = engine.app(&data);
    // The one left in the middle says when the queue is over.
    wait_for(&app, &left, "finished");
    assert_eq!(engine.take_calls().len(), 2);
    assert_eq!(
        call(&app, "get_ocr_status", &old).unwrap()["state"],
        "unread"
    );
}

/// The files of the book cannot go while a page is being read from them.
#[test]
fn a_book_is_removed_with_its_files_while_it_is_read() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let (app, book) = start_with("remove", &engine);
    let folder = data_folder("remove").join("library").join(&book);
    assert!(folder.exists());
    let (began, go) = engine.hold();
    call(&app, "start_ocr", &book).expect("starts");
    began.recv_timeout(WAIT).expect("a page began");
    let later = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(300));
        go.send(()).unwrap();
    });
    let removed = app.invoke("remove_book", json!({ "bookId": book, "keepNotes": false }));
    later.join().unwrap();
    assert_eq!(removed, Ok(Value::Null));
    assert!(!folder.exists());
    assert_eq!(call(&app, "get_ocr_status", &book), code("not_found"));
    assert_eq!(engine.take_calls().len(), 1);
}

/// A page can break the engine itself: the others are still read, and nothing waits for it.
#[test]
fn an_engine_that_breaks_does_not_stop_the_app() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let (app, book) = start_with("panic", &engine);
    let (began, go) = engine.hold();
    call(&app, "start_ocr", &book).expect("starts");
    began.recv_timeout(WAIT).expect("a page began");
    // The engine panics, for there is nobody to let it go.
    drop(go);
    assert_eq!(wait_for(&app, &book, "failed")["code"], "ocr_failed");
    call(&app, "start_ocr", &book).expect("starts again");
    wait_for(&app, &book, "finished");
    let removed = app.invoke("remove_book", json!({ "bookId": book, "keepNotes": false }));
    assert_eq!(removed, Ok(Value::Null));
}

#[test]
fn an_imported_book_is_read_without_asking() {
    // It loads once per process, and is not next to the executable of a test.
    let readers = readyomu_formats::readers(&sample_pdf::pdfium_dir());
    let bytes = scanned().bytes();
    let reader = readyomu_domain::pick_reader(&readers, "novo.pdf", &bytes).unwrap();
    reader.read(&bytes).expect("PDFium loads");
    let data = data_dir("ocr-commands-import");
    let app = FakeOcr::with(&["pt-BR"]).app(&data);
    let source = data.with_extension("novo.pdf");
    fs::write(&source, scanned().bytes()).unwrap();
    app.invoke("import_files", json!({ "paths": [source] }))
        .unwrap();
    let started = Instant::now();
    let book = loop {
        let books = app.invoke("list_books", json!({})).unwrap();
        if let Some(book) = books[0]["id"].as_str() {
            break book.to_owned();
        }
        assert!(started.elapsed() < WAIT, "the book was not imported");
        std::thread::sleep(Duration::from_millis(20));
    };
    wait_for(&app, &book, "finished");
}

#[test]
fn without_the_language_it_says_which_and_what_would_do() {
    let engine = FakeOcr::with(&["en-US"]);
    let (app, book) = start_with("language", &engine);
    let set = |tag: &str| {
        let body = json!({ "bookId": book, "language": tag });
        app.invoke("set_book_language", body).unwrap();
        call(&app, "start_ocr", &book).expect("answers with the state");
        wait_for(&app, &book, "language_missing")
    };
    let french = set("fr");
    assert_eq!(
        (&french["language"], &french["standIn"]),
        (&json!("fr"), &json!("en-US"))
    );
    let japanese = set("ja");
    assert_eq!(
        (&japanese["language"], &japanese["standIn"]),
        (&json!("ja"), &Value::Null)
    );
    assert!(engine.take_calls().is_empty());

    // The user installed it and tries again.
    engine.install(&["en-US", "ja"]);
    call(&app, "start_ocr", &book).unwrap();
    assert_eq!(wait_for(&app, &book, "finished")["language"], "ja");
}

#[test]
fn reads_again_in_the_language_asked_for() {
    let engine = FakeOcr::with(&["pt-BR", "en-US"]);
    let (app, book) = start_with("again", &engine);
    call(&app, "start_ocr", &book).unwrap();
    wait_for(&app, &book, "finished");
    let english = json!({ "bookId": book, "language": "en-US" });
    app.invoke("start_ocr", english).unwrap();
    let started = Instant::now();
    loop {
        let words = app.invoke("get_ocr_page", json!({ "bookId": book, "page": 2 }));
        if words
            .as_ref()
            .is_ok_and(|page| page["lines"][0][0]["text"] == "This")
        {
            break;
        }
        assert!(started.elapsed() < WAIT, "{words:?}");
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(wait_for(&app, &book, "finished")["language"], "en-US");
    assert!(sentence(2, "en-US").starts_with("This"));
}

#[test]
fn only_a_book_of_the_library_with_scanned_pages_is_read() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let data = data_dir("ocr-commands-refused");
    let app = engine.app(&data);
    let text = add(&app, &data, "texto.pdf", &Pdf::with_text().bytes());
    assert_eq!(
        call(&app, "get_ocr_status", &text).unwrap()["state"],
        "none"
    );
    assert_eq!(call(&app, "start_ocr", &text).unwrap()["state"], "none");

    let unknown = "018f0000-0000-7000-8000-000000000000";
    for command in ["start_ocr", "cancel_ocr", "get_ocr_status"] {
        assert_eq!(
            call(&app, command, "../x"),
            code("invalid_book_id"),
            "{command}"
        );
        assert_eq!(call(&app, command, unknown), code("not_found"), "{command}");
    }
    let page = json!({ "bookId": "../x", "page": 0 });
    assert_eq!(app.invoke("get_ocr_page", page), code("invalid_book_id"));
    let page = json!({ "bookId": text, "page": u32::MAX });
    assert_eq!(app.invoke("get_ocr_page", page), Ok(Value::Null));
    for language in ["", "pt_BR", "../../x"] {
        let body = json!({ "bookId": text, "language": language });
        assert_eq!(
            app.invoke("start_ocr", body),
            code("translation_invalid_language")
        );
    }
    // Well written, but not one of the engine.
    let scanned = add(&app, &data, "livro.pdf", &scanned().bytes());
    let body = json!({ "bookId": scanned, "language": "ja" });
    assert_eq!(app.invoke("start_ocr", body), code("ocr_language_missing"));
    assert!(engine.take_calls().is_empty());
}

#[test]
fn only_the_main_window_reads() {
    let (app, book) = start_with("acl", &FakeOcr::with(&["pt-BR"]));
    let other = app.open("other");
    let commands = [
        "start_ocr",
        "cancel_ocr",
        "get_ocr_status",
        "get_ocr_page",
        "list_ocr",
        "open_ocr_settings",
    ];
    for command in commands {
        let body = json!({ "bookId": book, "page": 0 });
        assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, command, body));
    }
}

// --- What the review found ---

/// The pages read before the engine broke are found in the search of the library.
#[test]
fn an_engine_that_breaks_leaves_the_pages_read_in_the_search() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let (app, book) = start_with("panic-index", &engine);
    let language = json!({ "bookId": book, "language": "pt" });
    app.invoke("set_book_language", language).unwrap();
    assert_eq!(readyomu_lib::indexer::sync(store(&app)).unwrap(), 1);
    let (first, go) = engine.hold();
    call(&app, "start_ocr", &book).expect("starts");
    first.recv_timeout(WAIT).expect("the first page began");
    let (second, breaks) = engine.hold();
    go.send(()).unwrap();
    second.recv_timeout(WAIT).expect("the second page began");
    drop(breaks);
    wait_for(&app, &book, "failed");
    let query = json!({ "query": "chamada zero" });
    let found = app.invoke("search_library", query).unwrap();
    assert_eq!(found["books"].as_array().unwrap().len(), 1);
}

/// `content.db` was made again, and the user imports the file to have the text back.
#[test]
fn a_book_imported_again_has_the_text_of_its_pages_back() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let (app, book) = start_with("import-again", &engine);
    let source = data_folder("import-again").with_extension("livro.pdf");
    let import = || {
        store(&app).content.delete(&book).unwrap();
        app.invoke("import_files", json!({ "paths": [source] }))
            .unwrap();
    };
    call(&app, "start_ocr", &book).expect("starts");
    wait_for(&app, &book, "finished");
    engine.take_calls();
    import();
    wait_for_text(&app, &book, "chamada dois");
    assert!(engine.take_calls().is_empty(), "nothing is read twice");
}

/// The same, of a book whose reading was left in the middle.
#[test]
fn a_book_imported_again_goes_on_with_its_reading() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let (app, book) = start_with("import-goes-on", &engine);
    let job = OcrJob {
        language: "pt-BR".into(),
        stopped: false,
        choice: None,
    };
    store(&app).ocr.set_job(&book, &job).unwrap();
    store(&app).content.delete(&book).unwrap();
    let source = data_folder("import-goes-on").with_extension("livro.pdf");
    app.invoke("import_files", json!({ "paths": [source] }))
        .unwrap();
    wait_for_text(&app, &book, "chamada dois");
}

#[test]
fn a_language_corrected_after_the_cancel_is_the_one_it_goes_on_in() {
    let engine = FakeOcr::with(&["en-US", "pt-BR"]);
    let (app, book) = start_with("corrected", &engine);
    let job = OcrJob {
        language: "en-US".into(),
        stopped: true,
        choice: None,
    };
    store(&app).ocr.set_job(&book, &job).unwrap();
    let language = json!({ "bookId": book, "language": "pt" });
    app.invoke("set_book_language", language).unwrap();
    call(&app, "start_ocr", &book).expect("goes on");
    let status = wait_for(&app, &book, "finished");
    assert_eq!(status["language"], "pt-BR");
}

/// French is not installed, and the user asked to read in English anyway.
#[test]
fn trying_again_keeps_the_language_the_user_asked_for() {
    let engine = FakeOcr::with(&["en-US"]);
    let (app, book) = start_with("asked", &engine);
    let set = |tag: &str| {
        let body = json!({ "bookId": book, "language": tag });
        app.invoke("set_book_language", body).unwrap();
    };
    set("fr");
    engine.break_pages(&[1]);
    let english = json!({ "bookId": book, "language": "en-US" });
    app.invoke("start_ocr", english).unwrap();
    assert_eq!(wait_for(&app, &book, "finished")["failed"], 1);
    engine.break_pages(&[]);
    call(&app, "start_ocr", &book).expect("tries again");
    let status = wait_for(&app, &book, "finished");
    assert_eq!(
        (&status["language"], &status["done"]),
        (&json!("en-US"), &json!(3))
    );
    // Until the user says the book is in yet another one.
    set("ja");
    call(&app, "start_ocr", &book).unwrap();
    assert_eq!(wait_for(&app, &book, "language_missing")["language"], "ja");
}

/// The window may open after the events, and hears of a book that only waits.
#[test]
fn the_window_knows_every_book_in_the_queue() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let data = data_dir("ocr-commands-list");
    let app = engine.app(&data);
    let first = add(&app, &data, "um.pdf", &scanned().bytes());
    let pages = vec![Page::Scanned, Page::Scanned];
    let second = add(&app, &data, "dois.pdf", &Pdf::pages(pages).bytes());
    let other = Pdf::pages(vec![Page::Scanned]);
    let quiet = add(&app, &data, "quieto.pdf", &other.bytes());
    let language = json!({ "bookId": second, "language": "ja" });
    app.invoke("set_book_language", language).unwrap();
    let list = || {
        let list = app.invoke("list_ocr", json!({})).unwrap();
        let of = |one: &Value| (one["bookId"].clone(), one["state"].clone());
        let list: Vec<_> = list.as_array().unwrap().iter().map(of).collect();
        list
    };
    let events = events(&app);
    let (began, go) = engine.hold();
    call(&app, "start_ocr", &first).expect("starts");
    began.recv_timeout(WAIT).expect("the first book began");
    call(&app, "start_ocr", &second).expect("is queued");
    let is = |book: &str, state: &str| (json!(book), json!(state));
    assert_eq!(list(), [is(&first, "reading"), is(&second, "queued")]);
    let heard = |book: &str, state: &str| {
        let mut heard = events.try_iter();
        heard.any(|event| event["bookId"] == book && event["state"] == state)
    };
    assert!(heard(&second, "queued"));
    call(&app, "cancel_ocr", &second).unwrap();
    assert!(heard(&second, "stopped"));
    assert_eq!(list(), [is(&first, "reading")]);

    call(&app, "start_ocr", &second).unwrap();
    go.send(()).unwrap();
    wait_for(&app, &second, "language_missing");
    assert_eq!(list(), [is(&second, "language_missing")]);
    assert_eq!(
        call(&app, "get_ocr_status", &quiet).unwrap()["state"],
        "unread"
    );
}

#[test]
fn a_book_that_could_not_be_removed_goes_on_being_read() {
    let engine = FakeOcr::with(&["pt-BR"]);
    let (app, book) = start_with("not-removed", &engine);
    // Something is where its folder would go.
    let library = data_folder("not-removed").join("library");
    let taken = library.join(format!(".import-removed-{book}"));
    fs::create_dir_all(taken.join("something")).unwrap();
    let (began, go) = engine.hold();
    call(&app, "start_ocr", &book).expect("starts");
    began.recv_timeout(WAIT).expect("a page began");
    let later = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(300));
        go.send(()).unwrap();
    });
    let removed = app.invoke("remove_book", json!({ "bookId": book, "keepNotes": false }));
    later.join().unwrap();
    assert!(removed.is_err(), "{removed:?}");
    wait_for_text(&app, &book, "chamada dois");
    assert_eq!(wait_for(&app, &book, "finished")["done"], 3);
}
