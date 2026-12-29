//! Where the second side of the split screen is, called the way the window calls it. It is
//! only for looking things up: it never counts as reading.

mod common;

use std::path::Path;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, bridge, data_dir};
use readyomu_domain::{BookFormat, Location};
use readyomu_lib::store::{Added, Database, NewBook, Segment, new_id};
use serde_json::{Value, json};
use tauri::Manager;

const TEXTS: [&str; 3] = [
    "Exercises of the book.",
    "Theory of the book.",
    "Answers of the book.",
];

fn add_book(app: &TestApp, format: BookFormat) -> String {
    let id = new_id();
    let book = NewBook {
        id: id.clone(),
        file_hash: format!("hash of {id}"),
        format,
        title: "Livro".into(),
        author: None,
        language: None,
        page_count: (format == BookFormat::Pdf).then_some(TEXTS.len() as u32),
        has_cover: false,
        needs_ocr: false,
    };
    let database = app.0.state::<Database>();
    let store = database.inner().store().unwrap();
    assert_eq!(store.library.add_book(&book).unwrap(), Added::New);
    let segments = TEXTS.map(|text| Segment {
        href: None,
        text: text.into(),
        needs_ocr: false,
    });
    store.content.save(&id, 1, &segments, &[]).unwrap();
    app.invoke("open_book", json!({ "bookId": id })).unwrap();
    id
}

/// What the view of a side tells when it stops: the same for both sides.
fn step(segment: i64, offset: i64, progress: f64) -> Value {
    json!({
        "cfi": "",
        "progress": progress,
        "segment": segment,
        "offset": offset,
        "visibleEnd": { "segment": segment, "offset": offset + 10 },
        "arrivedBy": "reading"
    })
}

fn get(app: &TestApp, book_id: &str) -> Result<Value, Value> {
    app.invoke("get_side_place", json!({ "bookId": book_id }))
}

fn set(app: &TestApp, book_id: &str, position: &Value) -> Result<Value, Value> {
    let body = json!({ "bookId": book_id, "position": position });
    app.invoke("set_side_place", body)
}

fn show(app: &TestApp, book_id: &str, start: (i64, i64), end: (i64, i64)) -> Result<Value, Value> {
    let place = |(segment, offset)| json!({ "segment": segment, "offset": offset });
    let body = json!({ "bookId": book_id, "start": place(start), "end": place(end) });
    app.invoke("show_side", body)
}

fn read_to(app: &TestApp, book_id: &str, position: &Value) {
    let body = json!({ "bookId": book_id, "position": position });
    app.invoke("save_reading_position", body).unwrap();
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

/// How many rows a table has, from the file itself.
fn rows(dir: &Path, table: &str) -> u32 {
    let conn = rusqlite::Connection::open(dir.join("readyomu.db")).unwrap();
    let sql = format!("SELECT count(*) FROM {table}");
    conn.query_row(&sql, [], |row| row.get(0))
        .expect("the table exists")
}

// --- Keeping it ---

#[test]
fn a_book_never_split_has_no_second_side() {
    let app = TestApp::start(&data_dir("side-place-none"));
    let book = add_book(&app, BookFormat::Epub);
    assert_eq!(get(&app, &book), Ok(Value::Null));
}

#[test]
fn the_place_is_still_there_after_a_restart() {
    let dir = data_dir("side-place-restart");
    let app = TestApp::start(&dir);
    let [epub, pdf] = [BookFormat::Epub, BookFormat::Pdf].map(|format| add_book(&app, format));
    let mut in_text = step(1, 7, 0.4);
    in_text["cfi"] = "epubcfi(/6/4!/4/2)".into();
    set(&app, &epub, &in_text).unwrap();
    let mut in_sheet = step(2, 300, 0.75);
    in_sheet["x"] = 750.into();
    set(&app, &pdf, &in_sheet).unwrap();
    drop(app);

    let app = TestApp::start(&dir);
    let kept = json!({ "cfi": "epubcfi(/6/4!/4/2)", "progress": 0.4, "segment": 1, "offset": 7 });
    assert_eq!(get(&app, &epub), Ok(kept));
    let kept = json!({ "cfi": "", "progress": 0.75, "segment": 2, "offset": 300, "x": 750 });
    assert_eq!(get(&app, &pdf), Ok(kept));
}

#[test]
fn a_new_place_takes_the_place_of_the_old_one() {
    let dir = data_dir("side-place-replace");
    let app = TestApp::start(&dir);
    let book = add_book(&app, BookFormat::Pdf);
    let mut half = step(1, 300, 0.4);
    half["x"] = 750.into();
    set(&app, &book, &half).unwrap();
    // A whole page has no `x`, and the old one does not stay behind.
    set(&app, &book, &step(0, 20, 0.1)).unwrap();
    let kept = json!({ "cfi": "", "progress": 0.1, "segment": 0, "offset": 20 });
    assert_eq!(get(&app, &book), Ok(kept));
    assert_eq!(rows(&dir, "side_places"), 1);
}

#[test]
fn the_place_goes_with_the_book() {
    let dir = data_dir("side-place-remove");
    let app = TestApp::start(&dir);
    let [kept, deleted] = [(); 2].map(|()| add_book(&app, BookFormat::Epub));
    for book in [&kept, &deleted] {
        set(&app, book, &step(1, 0, 0.4)).unwrap();
    }
    for (book, keep_notes) in [(&kept, true), (&deleted, false)] {
        let body = json!({ "bookId": book, "keepNotes": keep_notes });
        app.invoke("remove_book", body).unwrap();
        assert_eq!(get(&app, book), code("not_found"));
    }
    assert_eq!(rows(&dir, "side_places"), 1);
}

// --- Not reading ---

#[test]
fn the_second_side_does_not_count_as_reading() {
    let dir = data_dir("side-place-not-reading");
    let app = TestApp::start(&dir);
    let book = add_book(&app, BookFormat::Epub);
    read_to(&app, &book, &step(0, 4, 0.1));
    let position = || app.invoke("get_reading_position", json!({ "bookId": book }));
    let database = app.0.state::<Database>();
    let library = &database.inner().store().unwrap().library;
    let before = (position(), library.position(&book).unwrap());
    let progress = library.book(&book).unwrap().progress;
    let passages = rows(&dir, "reading_passages");

    for (segment, at) in [(0, 0.2), (1, 0.5), (2, 0.9)] {
        set(&app, &book, &step(segment, 9, at)).unwrap();
        show(&app, &book, (segment, 9), (segment, 19)).unwrap();
    }

    assert_eq!((position(), library.position(&book).unwrap()), before);
    let reached = before.1.unwrap().reached;
    assert!(reached.segment == 0, "{reached:?}");
    assert_eq!(library.book(&book).unwrap().progress, progress);
    assert_eq!(rows(&dir, "reading_passages"), passages);
}

#[test]
fn a_book_only_looked_up_was_not_read() {
    let dir = data_dir("side-place-only");
    let app = TestApp::start(&dir);
    let book = add_book(&app, BookFormat::Epub);
    set(&app, &book, &step(2, 0, 0.9)).unwrap();
    let position = app.invoke("get_reading_position", json!({ "bookId": book }));
    assert_eq!(position, Ok(Value::Null));
    assert_eq!(rows(&dir, "reading_passages"), 0);
}

// --- Refusing ---

#[test]
fn a_place_out_of_the_book_is_refused_and_changes_nothing() {
    let app = TestApp::start(&data_dir("side-place-wrong"));
    let pdf = add_book(&app, BookFormat::Pdf);
    set(&app, &pdf, &step(1, 300, 0.4)).unwrap();
    let kept = get(&app, &pdf);
    let long = "x".repeat(4_097);
    let wrong = [
        ("segment", json!(-1)),
        ("offset", json!(-1)),
        ("offset", json!(1_001)),
        ("x", json!(1_001)),
        ("x", json!(-1)),
        ("progress", json!(1.5)),
        ("cfi", json!(long)),
    ];
    for (name, value) in wrong {
        let mut position = step(1, 300, 0.4);
        position[name] = value;
        position["visibleEnd"] = json!({ "segment": 2, "offset": 1_000 });
        assert_eq!(set(&app, &pdf, &position), code("invalid_value"), "{name}");
    }
    assert_eq!(get(&app, &pdf), kept);
    // Only a PDF has halves.
    let epub = add_book(&app, BookFormat::Epub);
    let mut half = step(1, 3, 0.4);
    half["x"] = 500.into();
    assert_eq!(set(&app, &epub, &half), code("invalid_value"));
}

#[test]
fn a_view_out_of_the_book_is_refused() {
    let app = TestApp::start(&data_dir("side-place-view"));
    let pdf = add_book(&app, BookFormat::Pdf);
    for (start, end) in [
        ((-1, 0), (1, 0)),
        ((1, 0), (1, 1_001)),
        ((1, 500), (1, 499)),
    ] {
        let shown = show(&app, &pdf, start, end);
        assert_eq!(shown, code("invalid_value"), "{start:?} {end:?}");
    }
}

#[test]
fn unknown_and_invalid_books_are_refused() {
    let app = TestApp::start(&data_dir("side-place-unknown"));
    for (id, error) in [
        (new_id().as_str(), "not_found"),
        ("../x", "invalid_book_id"),
    ] {
        assert_eq!(get(&app, id), code(error));
        assert_eq!(set(&app, id, &step(0, 0, 0.1)), code(error));
        assert_eq!(show(&app, id, (0, 0), (0, 5)), code(error));
    }
}

#[test]
fn other_windows_and_sites_cannot_reach_it() {
    let app = TestApp::start(&data_dir("side-place-acl"));
    let book = add_book(&app, BookFormat::Epub);
    let place = json!({ "segment": 0, "offset": 0 });
    let body = json!({ "bookId": book, "position": step(0, 0, 0.1), "start": place, "end": place });
    let other = app.open("other");
    for cmd in ["get_side_place", "set_side_place", "show_side"] {
        // The main window can: what follows is not only a command that does not exist.
        app.invoke(cmd, body.clone()).expect(cmd);
        assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, cmd, body.clone()));
        let site = "https://example.com";
        assert_denied_by_acl(app.invoke_from(site, &app.main(), cmd, body.clone()));
    }
}

// --- What the AI sees ---

#[test]
fn the_ai_sees_the_side_shown_and_nothing_is_saved() {
    let dir = data_dir("side-place-ai");
    let app = TestApp::start(&dir);
    let book = add_book(&app, BookFormat::Epub);
    let connection = bridge::connection(&dir);
    let page = || {
        let answer = bridge::call(&connection, "read_current_page", json!({})).unwrap();
        answer["bookContent"].to_string()
    };
    read_to(&app, &book, &step(0, 0, 0.1));
    assert!(page().contains("Exercises"), "{}", page());

    let theory = TEXTS[1].len() as i64;
    show(&app, &book, (1, 0), (1, theory)).unwrap();
    assert!(page().contains("Theory"), "{}", page());
    assert!(!page().contains("Exercises"), "{}", page());
    assert_eq!(get(&app, &book), Ok(Value::Null));

    // Keeping the place of the second side is not showing it: the first may be in use.
    show(&app, &book, (0, 0), (0, 9)).unwrap();
    set(&app, &book, &step(1, 0, 0.4)).unwrap();
    assert!(page().contains("Exercises"), "{}", page());

    let database = app.0.state::<Database>();
    let library = &database.inner().store().unwrap().library;
    let saved = library.position(&book).unwrap().unwrap().position;
    let start = Location {
        segment: 0,
        offset: 0,
    };
    assert_eq!(saved.location, start);
}
