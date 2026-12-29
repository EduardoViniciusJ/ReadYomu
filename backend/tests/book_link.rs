//! Opening the app at a highlight or a note by a link that comes from outside.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::mpsc,
};

use readyomu_domain::{
    BookFormat, BookLink, HighlightAnchor, HighlightColor, LinkTarget, Location,
};
use readyomu_lib::book_link::{
    PendingLink, from_args, mark_during_update, receive, receive_at_start,
};
use readyomu_lib::store::{Added, Annotations, NewBook, Passage, Store, new_id};
use serde_json::{Value, json};
use tauri::{
    App, Listener, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

const LOCAL_URL: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};

/// Empty data folder of one test, inside `target/`. Never the user's folder.
fn data_dir(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("book-link-{test}"));
    let _ = fs::remove_dir_all(&dir);
    dir
}

/// The app over a new data folder, and a second door to its database.
fn start(test: &str) -> (App<MockRuntime>, Store) {
    let dir = data_dir(test);
    let store = Store::open(&dir).unwrap();
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    readyomu_lib::start(app.handle(), &dir).expect("app starts");
    (app, store)
}

fn main_window(app: &App<MockRuntime>) -> WebviewWindow<MockRuntime> {
    app.get_webview_window("main").expect("main window is open")
}

fn take(window: &WebviewWindow<MockRuntime>) -> Result<Value, Value> {
    let request = InvokeRequest {
        cmd: "take_book_link".into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: LOCAL_URL.parse().unwrap(),
        body: InvokeBody::Json(json!({})),
        headers: Default::default(),
        invoke_key: tauri::test::INVOKE_KEY.to_string(),
    };
    get_ipc_response(window, request).map(|response| response.deserialize().unwrap())
}

/// What the window gets for `link`.
fn open_link(app: &App<MockRuntime>, link: &str) -> Result<Value, Value> {
    app.state::<PendingLink>().keep(link.into());
    take(&main_window(app))
}

fn refused(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

fn add_book(store: &Store, hash: &str) -> String {
    let book = NewBook {
        id: new_id(),
        file_hash: hash.into(),
        format: BookFormat::Epub,
        title: hash.into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    assert_eq!(store.library.add_book(&book).unwrap(), Added::New);
    book.id
}

fn add_highlight(store: &Store, book: &str) -> String {
    let anchor = HighlightAnchor::Epub {
        cfi: "epubcfi(/6/4!/4/2,/1:0,/1:9)".into(),
    };
    let passage = Passage {
        location: Location {
            segment: 0,
            offset: 0,
        },
        anchor,
        quote: "Uma frase".into(),
        prefix: String::new(),
        suffix: String::new(),
    };
    let color = HighlightColor::Yellow;
    store
        .library
        .add_highlight(book, &passage, color, None)
        .unwrap()
}

/// A note of the whole book.
fn add_note(store: &Store, book: &str) -> String {
    store.library.add_note(book, None, "Ler de novo").unwrap()
}

fn url(book: &str, target: LinkTarget) -> String {
    BookLink {
        book: book.into(),
        target,
    }
    .url()
}

#[test]
fn only_the_main_window_takes_a_link() {
    let (app, _store) = start("acl");
    let other = WebviewWindowBuilder::new(&app, "other", WebviewUrl::default())
        .build()
        .expect("window opens");
    let error = take(&other).expect_err("must be denied").to_string();
    assert!(error.contains("not allowed"), "not an ACL denial: {error}");
    assert_eq!(take(&main_window(&app)), Ok(Value::Null));
}

#[test]
fn a_link_is_answered_once_with_the_book_and_the_item() {
    let (app, store) = start("once");
    let book = add_book(&store, "a");
    let highlight = add_highlight(&store, &book);
    let note = add_note(&store, &book);

    let link = url(&book, LinkTarget::Highlight(highlight.clone()));
    let expected = json!({ "bookId": book, "highlight": highlight });
    assert_eq!(open_link(&app, &link), Ok(expected));
    assert_eq!(take(&main_window(&app)), Ok(Value::Null));

    let link = url(&book, LinkTarget::Note(note.clone()));
    let expected = json!({ "bookId": book, "note": note });
    assert_eq!(open_link(&app, &link), Ok(expected));
}

#[test]
fn a_newer_link_replaces_the_one_not_taken() {
    let (app, store) = start("newer");
    let book = add_book(&store, "a");
    let note = add_note(&store, &book);
    app.state::<PendingLink>().keep("readyomu://bad".into());
    let answer = open_link(&app, &url(&book, LinkTarget::Note(note.clone())));
    assert_eq!(answer, Ok(json!({ "bookId": book, "note": note })));
}

#[test]
fn a_bad_link_is_refused_once() {
    let (app, _store) = start("invalid");
    for link in ["readyomu://open/../note/1", "readyomu://", "C:\\a.pdf"] {
        assert_eq!(
            open_link(&app, link),
            refused("book_link_invalid"),
            "{link}"
        );
        assert_eq!(take(&main_window(&app)), Ok(Value::Null));
    }
}

#[test]
fn a_book_that_is_not_in_the_library_is_refused() {
    let (app, store) = start("book");
    let book = add_book(&store, "a");
    let note = add_note(&store, &book);
    let unknown = url(&new_id(), LinkTarget::Note(note.clone()));
    assert_eq!(open_link(&app, &unknown), refused("book_link_book_missing"));

    store.remove_book(&book, Annotations::Keep).unwrap();
    let removed = url(&book, LinkTarget::Note(note));
    assert_eq!(open_link(&app, &removed), refused("book_link_book_missing"));
}

#[test]
fn an_item_that_is_gone_or_of_another_book_is_refused() {
    let (app, store) = start("item");
    let book = add_book(&store, "a");
    let other = add_book(&store, "b");
    let highlight = add_highlight(&store, &book);
    let note = add_note(&store, &book);
    let missing = refused("book_link_item_missing");
    for link in [
        url(&book, LinkTarget::Highlight(new_id())),
        url(&book, LinkTarget::Note(new_id())),
        // A highlight is not a note, and each belongs to its book.
        url(&book, LinkTarget::Note(highlight.clone())),
        url(&other, LinkTarget::Highlight(highlight.clone())),
        url(&other, LinkTarget::Note(note.clone())),
    ] {
        assert_eq!(open_link(&app, &link), missing, "{link}");
    }
    store.library.delete_highlight(&highlight).unwrap();
    let deleted = url(&book, LinkTarget::Highlight(highlight));
    assert_eq!(open_link(&app, &deleted), missing);
}

fn args(all: &[&str]) -> Vec<String> {
    all.iter().map(|arg| (*arg).into()).collect()
}

#[test]
fn only_the_program_and_one_link_count() {
    let link = "readyomu://open/x";
    assert_eq!(from_args(&args(&["app.exe", link])), Some(link.into()));
    for refused in [
        vec!["app.exe"],
        vec![link],
        vec!["app.exe", "C:\\book.pdf"],
        vec!["app.exe", "--flag"],
        vec!["app.exe", "https://example.com"],
        vec!["app.exe", link, "--flag"],
        vec!["app.exe", "--flag", link],
        vec!["app.exe", link, link],
    ] {
        assert_eq!(from_args(&args(&refused)), None, "{refused:?}");
    }
}

#[test]
fn a_link_that_arrives_waits_and_the_window_is_told_without_it() {
    let (app, _store) = start("receive");
    let (sender, events) = mpsc::channel();
    main_window(&app).listen("book-link", move |event| {
        let _ = sender.send(event.payload().to_owned());
    });

    receive(app.handle(), &args(&["app.exe", "--flag"]));
    assert!(events.try_recv().is_err());
    assert_eq!(app.state::<PendingLink>().take(), None);

    let link = "readyomu://open/x";
    receive(app.handle(), &args(&["app.exe", link]));
    assert_eq!(events.try_recv(), Ok("null".to_owned()));
    assert_eq!(app.state::<PendingLink>().take(), Some(link.into()));
}

/// The version the app ran before the update.
const OLDER: &str = "0.0.1";

/// An installation that went through, started by an app opened with `args`.
fn mark_before_update(dir: &Path, args: &[String], version: &str) {
    mark_during_update(dir, args, version, || Ok::<(), ()>(())).unwrap();
}

#[test]
fn a_failed_installation_leaves_no_mark() {
    let (app, _store) = start("update-failed");
    let dir = data_dir("update-failed-mark");
    fs::create_dir_all(&dir).unwrap();
    let first = args(&["app.exe", "readyomu://open/first"]);

    let failed = mark_during_update(&dir, &first, OLDER, || Err("cancelled"));
    assert_eq!(failed, Err("cancelled"));
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
    receive_at_start(app.handle(), &dir, &first);
    let pending = app.state::<PendingLink>();
    assert_eq!(pending.take(), Some("readyomu://open/first".into()));
}

#[test]
fn an_installation_given_up_after_the_app_closed_loses_no_click() {
    let (app, _store) = start("update-given-up");
    let dir = data_dir("update-given-up-mark");
    fs::create_dir_all(&dir).unwrap();
    let first = args(&["app.exe", "readyomu://open/first"]);

    // Still the version of the app that started it: nothing was installed.
    let version = app.package_info().version.to_string();
    mark_before_update(&dir, &first, &version);
    receive_at_start(app.handle(), &dir, &first);
    let pending = app.state::<PendingLink>();
    assert_eq!(pending.take(), Some("readyomu://open/first".into()));
}

#[test]
fn an_update_does_not_follow_the_link_the_app_started_with_again() {
    let (app, _store) = start("update");
    let dir = data_dir("update-mark");
    fs::create_dir_all(&dir).unwrap();
    let first = args(&["app.exe", "readyomu://open/first"]);
    let pending = app.state::<PendingLink>();

    mark_before_update(&dir, &first, OLDER);
    // The installer opens the app again with the same arguments.
    receive_at_start(app.handle(), &dir, &first);
    assert_eq!(pending.take(), None);
    // Only that once: the same link clicked later opens.
    receive_at_start(app.handle(), &dir, &first);
    assert_eq!(pending.take(), Some("readyomu://open/first".into()));
}

#[test]
fn after_an_update_another_link_still_opens() {
    let (app, _store) = start("update-other");
    let dir = data_dir("update-other-mark");
    fs::create_dir_all(&dir).unwrap();
    let pending = app.state::<PendingLink>();

    mark_before_update(&dir, &args(&["app.exe", "readyomu://open/first"]), OLDER);
    let second = args(&["app.exe", "readyomu://open/second"]);
    receive_at_start(app.handle(), &dir, &second);
    assert_eq!(pending.take(), Some("readyomu://open/second".into()));
    // The mark is gone with that start.
    receive_at_start(
        app.handle(),
        &dir,
        &args(&["app.exe", "readyomu://open/first"]),
    );
    assert_eq!(pending.take(), Some("readyomu://open/first".into()));
}
