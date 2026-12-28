//! How the pages of a PDF are shown, and the places that need to know how far across the
//! page they are, called the way the window calls them.

mod common;

use std::path::Path;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Added, Database, NewBook, Store, migrations, new_id};
use serde_json::{Value, json};
use tauri::Manager;

const PAGES: u32 = 7;

fn start(test: &str) -> TestApp {
    TestApp::start(&data_dir(&format!("pdf-view-{test}")))
}

fn add_book(app: &TestApp, format: BookFormat) -> String {
    let id = new_id();
    let book = NewBook {
        id: id.clone(),
        file_hash: format!("hash of {id}"),
        format,
        title: "Livro".into(),
        author: None,
        language: None,
        page_count: (format == BookFormat::Pdf).then_some(PAGES),
        has_cover: false,
        needs_ocr: false,
    };
    let database = app.0.state::<Database>();
    let library = &database.inner().store().unwrap().library;
    assert_eq!(library.add_book(&book).unwrap(), Added::New);
    id
}

fn plain() -> Value {
    json!({
        "cropMargins": false,
        "splitPages": false,
        "turn": 0,
        "pageTurns": [],
        "content": null
    })
}

fn arranged() -> Value {
    json!({
        "cropMargins": true,
        "splitPages": true,
        "turn": 90,
        "pageTurns": [{ "page": 0, "turn": 0 }, { "page": 6, "turn": 270 }],
        "content": {
            "odd": { "x": 0.125, "y": 0.0625, "w": 0.75, "h": 0.875 },
            "even": { "x": 0.0625, "y": 0.0625, "w": 0.75, "h": 0.875 }
        }
    })
}

fn get(app: &TestApp, book_id: &str) -> Result<Value, Value> {
    app.invoke("get_pdf_view", json!({ "bookId": book_id }))
}

fn set(app: &TestApp, book_id: &str, view: &Value) -> Result<Value, Value> {
    app.invoke("set_pdf_view", json!({ "bookId": book_id, "view": view }))
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

fn rows(dir: &Path) -> u32 {
    let conn = rusqlite::Connection::open(dir.join("readyomu.db")).unwrap();
    conn.query_row("SELECT count(*) FROM pdf_views", [], |row| row.get(0))
        .expect("the table exists")
}

#[test]
fn a_book_opens_with_its_pages_as_they_are() {
    let app = start("default");
    let book = add_book(&app, BookFormat::Pdf);
    assert_eq!(get(&app, &book), Ok(plain()));
}

#[test]
fn the_arrangement_is_still_there_after_a_restart() {
    let dir = data_dir("pdf-view-restart");
    let app = TestApp::start(&dir);
    let book = add_book(&app, BookFormat::Pdf);
    set(&app, &book, &arranged()).unwrap();
    drop(app);
    let app = TestApp::start(&dir);
    assert_eq!(get(&app, &book), Ok(arranged()));
}

#[test]
fn each_book_has_its_own_and_saving_replaces_it() {
    let app = start("own");
    let first = add_book(&app, BookFormat::Pdf);
    let second = add_book(&app, BookFormat::Pdf);
    set(&app, &first, &arranged()).unwrap();
    let mut turned = plain();
    turned["turn"] = json!(180);
    set(&app, &second, &turned).unwrap();
    assert_eq!(get(&app, &first), Ok(arranged()));
    assert_eq!(get(&app, &second), Ok(turned));
    set(&app, &first, &plain()).unwrap();
    assert_eq!(get(&app, &first), Ok(plain()));
}

#[test]
fn a_view_the_book_cannot_show_is_refused_and_changes_nothing() {
    let app = start("invalid");
    let book = add_book(&app, BookFormat::Pdf);
    set(&app, &book, &arranged()).unwrap();
    let with = |field: &str, value: Value| {
        let mut view = arranged();
        view[field] = value;
        view
    };
    for wrong in [
        with("turn", json!(45)),
        with("pageTurns", json!([{ "page": PAGES, "turn": 90 }])),
        with(
            "content",
            json!({
                "odd": { "x": 0.5, "y": 0.0, "w": 0.75, "h": 1.0 },
                "even": { "x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0 }
            }),
        ),
    ] {
        assert_eq!(set(&app, &book, &wrong), code("invalid_pdf_view"));
    }
    assert_eq!(get(&app, &book), Ok(arranged()));
}

#[test]
fn a_book_without_pages_of_a_pdf_is_refused() {
    let app = start("format");
    for format in [BookFormat::Epub, BookFormat::Txt] {
        let book = add_book(&app, format);
        assert_eq!(get(&app, &book), code("invalid_pdf_view"));
        assert_eq!(set(&app, &book, &plain()), code("invalid_pdf_view"));
    }
}

#[test]
fn unknown_and_invalid_books_are_refused() {
    let app = start("unknown");
    let unknown = new_id();
    assert_eq!(get(&app, &unknown), code("not_found"));
    assert_eq!(set(&app, &unknown, &plain()), code("not_found"));
    assert_eq!(get(&app, "../x"), code("invalid_book_id"));
    assert_eq!(set(&app, "../x", &plain()), code("invalid_book_id"));
}

#[test]
fn the_arrangement_goes_with_the_book_like_its_notes() {
    let dir = data_dir("pdf-view-remove");
    let app = TestApp::start(&dir);
    let [kept, deleted] = [(); 2].map(|()| add_book(&app, BookFormat::Pdf));
    set(&app, &kept, &arranged()).unwrap();
    set(&app, &deleted, &arranged()).unwrap();
    assert_eq!(rows(&dir), 2);
    for (book, keep_notes) in [(&kept, true), (&deleted, false)] {
        let body = json!({ "bookId": book, "keepNotes": keep_notes });
        app.invoke("remove_book", body).unwrap();
        assert_eq!(get(&app, book), code("not_found"));
    }
    assert_eq!(rows(&dir), 1);
}

#[test]
fn other_windows_and_sites_cannot_reach_it() {
    let app = start("acl");
    let book = add_book(&app, BookFormat::Pdf);
    let other = app.open("other");
    let body = json!({ "bookId": book, "view": plain() });
    for cmd in ["get_pdf_view", "set_pdf_view"] {
        assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, cmd, body.clone()));
        let site = "https://example.com";
        assert_denied_by_acl(app.invoke_from(site, &app.main(), cmd, body.clone()));
    }
}

#[test]
fn a_database_of_the_version_before_keeps_its_data() {
    let dir = data_dir("pdf-view-upgrade");
    std::fs::create_dir_all(&dir).unwrap();
    let before = [
        include_str!("../src/store/library_v1.sql"),
        include_str!("../src/store/library_v2.sql"),
        include_str!("../src/store/library_v3.sql"),
        include_str!("../src/store/library_v4.sql"),
        include_str!("../src/store/library_v5.sql"),
        include_str!("../src/store/library_v6.sql"),
        include_str!("../src/store/library_v7.sql"),
        include_str!("../src/store/library_v8.sql"),
        include_str!("../src/store/library_v9.sql"),
        include_str!("../src/store/library_v10.sql"),
    ];
    let path = dir.join("readyomu.db");
    let conn = migrations::open(&path, &dir.join("backups"), &before).unwrap();
    conn.execute_batch(
        "INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at)
         VALUES ('b', 'h', 'pdf', 'Mine', 'mine', 1, 1);
         INSERT INTO positions (book_id, segment, offset, progress, created_at, updated_at)
         VALUES ('b', 3, 400, 0.5, 1, 1);
         INSERT INTO bookmarks (id, book_id, segment, offset, created_at, updated_at)
         VALUES ('m', 'b', 2, 300, 1, 1);",
    )
    .unwrap();
    drop(conn);

    let store = Store::open(&dir).unwrap();
    assert_eq!(rows(&dir), 0);
    let position = store.library.position("b").unwrap().unwrap().position;
    let found = (position.location.segment, position.location.offset);
    assert_eq!((found, position.x), ((3, 400), None));
    let bookmarks = store.library.bookmarks("b").unwrap();
    assert_eq!(bookmarks.len(), 1);
    let found = (bookmarks[0].location.segment, bookmarks[0].location.offset);
    assert_eq!((found, bookmarks[0].x), ((2, 300), None));
}

// --- How far across the page a place is ---

fn step(offset: u32, x: Value) -> Value {
    let mut step = json!({
        "cfi": "",
        "progress": 0.5,
        "segment": 1,
        "offset": offset,
        "visibleEnd": { "segment": 1, "offset": 1000 },
        "arrivedBy": "reading"
    });
    if !x.is_null() {
        step["x"] = x;
    }
    step
}

fn save(app: &TestApp, book_id: &str, position: Value) -> Result<Value, Value> {
    let body = json!({ "bookId": book_id, "position": position });
    app.invoke("save_reading_position", body)
}

fn position(app: &TestApp, book_id: &str) -> Value {
    let body = json!({ "bookId": book_id });
    app.invoke("get_reading_position", body).unwrap()
}

#[test]
fn the_position_keeps_the_half_of_the_sheet() {
    let app = start("position");
    let book = add_book(&app, BookFormat::Pdf);
    save(&app, &book, step(300, json!(750))).unwrap();
    let saved = position(&app, &book);
    assert_eq!((&saved["offset"], &saved["x"]), (&json!(300), &json!(750)));
    // A whole page has none, and an old one does not stay behind.
    save(&app, &book, step(400, Value::Null)).unwrap();
    let saved = position(&app, &book);
    assert_eq!((&saved["offset"], saved.get("x")), (&json!(400), None));
}

#[test]
fn a_bookmark_keeps_the_half_of_the_sheet() {
    let app = start("bookmark");
    let book = add_book(&app, BookFormat::Pdf);
    let bookmark = |x: Value| {
        let mut bookmark =
            json!({ "cfi": "", "segment": 1, "offset": 300, "quote": "", "label": null });
        if !x.is_null() {
            bookmark["x"] = x;
        }
        json!({ "bookId": book, "bookmark": bookmark })
    };
    let half = app.invoke("add_bookmark", bookmark(json!(750))).unwrap();
    assert_eq!(half["x"], 750);
    let whole = app.invoke("add_bookmark", bookmark(Value::Null)).unwrap();
    assert_eq!(whole.get("x"), None);
    let listed = app.invoke("list_bookmarks", json!({ "bookId": book }));
    assert_eq!(listed, Ok(json!([half, whole])));
    for wrong in [-1, 1_001] {
        let added = app.invoke("add_bookmark", bookmark(json!(wrong)));
        assert_eq!(added, code("invalid_value"), "{wrong}");
    }
}

#[test]
fn a_place_outside_the_page_or_in_another_format_is_refused() {
    let app = start("across");
    let pdf = add_book(&app, BookFormat::Pdf);
    for wrong in [-1, 1_001] {
        let saved = save(&app, &pdf, step(300, json!(wrong)));
        assert_eq!(saved, code("invalid_value"), "{wrong}");
    }
    let epub = add_book(&app, BookFormat::Epub);
    let saved = save(&app, &epub, step(300, json!(500)));
    assert_eq!(saved, code("invalid_value"));
}
