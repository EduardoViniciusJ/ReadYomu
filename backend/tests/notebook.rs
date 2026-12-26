//! The notebook commands, called the way the window calls them.

mod common;

use std::path::Path;

use readyomu_domain::{BookFormat, MAX_NOTEBOOK_UNITS};
use readyomu_lib::store::{Added, Database, NewBook, Store, migrations, new_id};
use serde_json::{Value, json};
use tauri::Manager;

use common::{TestApp, assert_denied_by_acl, data_dir};

fn start(test: &str) -> TestApp {
    TestApp::start(&data_dir(&format!("notebook-{test}")))
}

fn add_book(app: &TestApp, title: &str) -> String {
    let book = NewBook {
        id: new_id(),
        file_hash: format!("hash of {title}"),
        format: BookFormat::Txt,
        title: title.into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    let database = app.0.state::<Database>();
    let library = &database.inner().store().unwrap().library;
    assert_eq!(library.add_book(&book).unwrap(), Added::New);
    book.id
}

fn get(app: &TestApp, book_id: &str) -> Result<Value, Value> {
    app.invoke("get_notebook", json!({ "bookId": book_id }))
}

fn set(app: &TestApp, book_id: &str, body: &str) -> Result<Value, Value> {
    app.invoke("set_notebook", json!({ "bookId": book_id, "body": body }))
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

fn remove(app: &TestApp, book_id: &str, keep_notes: bool) {
    let body = json!({ "bookId": book_id, "keepNotes": keep_notes });
    app.invoke("remove_book", body).unwrap();
}

#[test]
fn a_book_starts_with_an_empty_notebook() {
    let app = start("empty");
    let book = add_book(&app, "one");
    assert_eq!(get(&app, &book), Ok(json!("")));
}

#[test]
fn the_text_is_still_there_after_a_restart() {
    let dir = data_dir("notebook-restart");
    let app = TestApp::start(&dir);
    let book = add_book(&app, "one");
    set(&app, &book, "# Ideas\n- the lighthouse 😀\n").unwrap();
    drop(app);
    let app = TestApp::start(&dir);
    assert_eq!(
        get(&app, &book),
        Ok(json!("# Ideas\n- the lighthouse 😀\n"))
    );
}

#[test]
fn each_book_has_its_own_and_saving_replaces_it() {
    let app = start("own");
    let (first, second) = (add_book(&app, "one"), add_book(&app, "two"));
    set(&app, &first, "old").unwrap();
    set(&app, &second, "other").unwrap();
    set(&app, &first, "new").unwrap();
    assert_eq!(get(&app, &first), Ok(json!("new")));
    assert_eq!(get(&app, &second), Ok(json!("other")));
}

#[test]
fn an_empty_text_clears_the_notebook() {
    let app = start("clear");
    let book = add_book(&app, "one");
    set(&app, &book, "something").unwrap();
    assert_eq!(get(&app, &book), Ok(json!("something")));
    set(&app, &book, "").unwrap();
    assert_eq!(get(&app, &book), Ok(json!("")));
}

#[test]
fn a_text_over_the_limit_is_refused_and_changes_nothing() {
    let app = start("limit");
    let book = add_book(&app, "one");
    let full = "a".repeat(MAX_NOTEBOOK_UNITS);
    set(&app, &book, &full).unwrap();
    let over = format!("{full}b");
    assert_eq!(set(&app, &book, &over), code("notebook_too_long"));
    assert_eq!(get(&app, &book), Ok(json!(full)));
}

#[test]
fn unknown_and_invalid_books_are_refused() {
    let app = start("unknown");
    let unknown = new_id();
    assert_eq!(get(&app, &unknown), code("not_found"));
    assert_eq!(set(&app, &unknown, "text"), code("not_found"));
    assert_eq!(get(&app, "../x"), code("invalid_book_id"));
    assert_eq!(set(&app, "../x", "text"), code("invalid_book_id"));
}

#[test]
fn a_removed_book_is_out_of_reach() {
    let app = start("removed");
    let book = add_book(&app, "one");
    set(&app, &book, "text").unwrap();
    remove(&app, &book, true);
    assert_eq!(get(&app, &book), code("not_found"));
    assert_eq!(set(&app, &book, "changed"), code("not_found"));
}

fn rows(dir: &Path) -> u32 {
    let conn = rusqlite::Connection::open(dir.join("readyomu.db")).unwrap();
    conn.query_row("SELECT count(*) FROM notebooks", [], |row| row.get(0))
        .unwrap()
}

#[test]
fn removing_a_book_with_its_notes_deletes_the_notebook() {
    let dir = data_dir("notebook-delete");
    let app = TestApp::start(&dir);
    let book = add_book(&app, "one");
    set(&app, &book, "text").unwrap();
    assert_eq!(rows(&dir), 1);
    remove(&app, &book, false);
    assert_eq!(rows(&dir), 0);
}

#[test]
fn keeping_the_notes_keeps_the_notebook_for_a_new_import() {
    let dir = data_dir("notebook-keep");
    let app = TestApp::start(&dir);
    let book = add_book(&app, "one");
    set(&app, &book, "text").unwrap();
    remove(&app, &book, true);
    assert_eq!(rows(&dir), 1);
}

#[test]
fn a_database_of_the_version_before_keeps_its_data() {
    let dir = data_dir("notebook-upgrade");
    std::fs::create_dir_all(&dir).unwrap();
    let before = [
        include_str!("../src/store/library_v1.sql"),
        include_str!("../src/store/library_v2.sql"),
        include_str!("../src/store/library_v3.sql"),
        include_str!("../src/store/library_v4.sql"),
        include_str!("../src/store/library_v5.sql"),
        include_str!("../src/store/library_v6.sql"),
    ];
    let path = dir.join("readyomu.db");
    let conn = migrations::open(&path, &dir.join("backups"), &before).unwrap();
    conn.execute_batch(
        "INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at)
         VALUES ('b', 'h', 'txt', 'Mine', 'mine', 1, 1);",
    )
    .unwrap();
    drop(conn);
    let store = Store::open(&dir).unwrap();
    assert_eq!(store.library.book("b").unwrap().title, "Mine");
    assert_eq!(rows(&dir), 0);
}

#[test]
fn other_windows_and_sites_cannot_reach_the_notebook() {
    let app = start("acl");
    let book = add_book(&app, "one");
    let other = app.open("other");
    let body = json!({ "bookId": book, "body": "text" });
    for cmd in ["get_notebook", "set_notebook"] {
        assert_denied_by_acl(app.invoke_from(common::LOCAL_URL, &other, cmd, body.clone()));
        let site = "https://example.com";
        assert_denied_by_acl(app.invoke_from(site, &app.main(), cmd, body.clone()));
    }
}
