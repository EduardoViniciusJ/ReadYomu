//! The collection commands, called the way the window calls them.

mod common;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Added, Annotations, Database, NewBook, Store, new_id};
use serde_json::{Value, json};
use tauri::Manager;

fn start(test: &str) -> TestApp {
    TestApp::start(&data_dir(&format!("collections-{test}")))
}

fn store(app: &TestApp) -> &Store {
    app.0.state::<Database>().inner().store().unwrap()
}

fn new_book(title: &str) -> NewBook {
    NewBook {
        id: new_id(),
        file_hash: format!("hash of {title}"),
        format: BookFormat::Epub,
        title: title.into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    }
}

fn add_book(app: &TestApp, title: &str) -> String {
    let book = new_book(title);
    assert_eq!(store(app).library.add_book(&book).unwrap(), Added::New);
    book.id
}

/// Creates a collection and returns its id.
fn create(app: &TestApp, name: &str) -> String {
    let created = app.invoke("create_collection", json!({ "name": name }));
    created.unwrap()["id"].as_str().unwrap().to_owned()
}

fn set_book(app: &TestApp, id: &str, book_id: &str, included: bool) -> Result<Value, Value> {
    let body = json!({ "id": id, "bookId": book_id, "included": included });
    app.invoke("set_book_in_collection", body)
}

fn list(app: &TestApp) -> Value {
    app.invoke("list_collections", json!({})).unwrap()
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

#[test]
fn only_the_local_main_window_may_call_the_commands() {
    let app = start("acl");
    let (other, main) = (app.open("other"), app.main());
    for (cmd, body) in [
        ("list_collections", json!({})),
        ("create_collection", json!({ "name": "Um" })),
        ("rename_collection", json!({ "id": "x", "name": "Um" })),
        ("delete_collection", json!({ "id": "x" })),
        (
            "set_book_in_collection",
            json!({ "id": "x", "bookId": "y", "included": true }),
        ),
    ] {
        for (url, window) in [(LOCAL_URL, &other), ("https://example.com", &main)] {
            let denied = app.invoke_from(url, window, cmd, body.clone());
            // What a command missing from the manifest answers.
            let text = format!("{denied:?}");
            assert!(!text.contains("Command not found"), "{cmd}: {text}");
            assert_denied_by_acl(denied);
        }
    }
}

#[test]
fn collections_are_listed_by_name_with_their_books() {
    let app = start("list");
    assert_eq!(list(&app), json!([]));
    let (dom, quincas) = (add_book(&app, "Dom Casmurro"), add_book(&app, "Quincas"));
    let zen = app.invoke("create_collection", json!({ "name": "  Zen  " }));
    let zen = zen.unwrap();
    assert_eq!(zen["name"], "Zen");
    assert_eq!(zen["bookIds"], json!([]));
    let zen = zen["id"].as_str().unwrap();
    let agua = create(&app, "Água");

    // Twice is the same as once.
    for book in [&quincas, &dom, &dom] {
        assert_eq!(set_book(&app, zen, book, true), Ok(Value::Null));
    }
    assert_eq!(set_book(&app, &agua, &dom, true), Ok(Value::Null));
    assert_eq!(
        list(&app),
        json!([
            { "id": agua, "name": "Água", "bookIds": [dom] },
            { "id": zen, "name": "Zen", "bookIds": [dom, quincas] },
        ])
    );

    for _ in 0..2 {
        assert_eq!(set_book(&app, zen, &dom, false), Ok(Value::Null));
    }
    assert_eq!(list(&app)[1]["bookIds"], json!([quincas]));
    assert_eq!(list(&app)[0]["bookIds"], json!([dom]));
}

#[test]
fn a_collection_is_renamed_and_deleted_without_losing_books() {
    let app = start("rename");
    let book = add_book(&app, "Dom Casmurro");
    let id = create(&app, "Estudo");
    set_book(&app, &id, &book, true).unwrap();

    let renamed = app.invoke("rename_collection", json!({ "id": id, "name": " Provas " }));
    assert_eq!(renamed, Ok(Value::Null));
    assert_eq!(
        list(&app),
        json!([{ "id": id, "name": "Provas", "bookIds": [book] }])
    );
    // The name it already has is not taken.
    let same = app.invoke("rename_collection", json!({ "id": id, "name": "Provas" }));
    assert_eq!(same, Ok(Value::Null));

    let deleted = app.invoke("delete_collection", json!({ "id": id }));
    assert_eq!(deleted, Ok(Value::Null));
    assert_eq!(list(&app), json!([]));
    let books = app.invoke("list_books", json!({})).unwrap();
    assert_eq!(books[0]["id"], json!(book));
}

#[test]
fn bad_names_are_refused() {
    let app = start("names");
    let id = create(&app, "Um");
    create(&app, "Dois");
    let longest = "é".repeat(100);
    create(&app, &longest);
    let too_long = "é".repeat(101);
    for (name, expected) in [
        ("", "invalid_value"),
        ("  ", "invalid_value"),
        (too_long.as_str(), "invalid_value"),
        (" Dois ", "collection_name_taken"),
    ] {
        let created = app.invoke("create_collection", json!({ "name": name }));
        assert_eq!(created, code(expected), "create {name:?}");
        let renamed = app.invoke("rename_collection", json!({ "id": id, "name": name }));
        assert_eq!(renamed, code(expected), "rename {name:?}");
    }
    assert_eq!(list(&app).as_array().unwrap().len(), 3);
}

#[test]
fn unknown_collections_and_books_are_refused() {
    let app = start("unknown");
    let (book, id) = (add_book(&app, "Dom Casmurro"), create(&app, "Um"));
    let missing = new_id();
    for bad in ["", "../../readyomu.db", &missing] {
        let gone = code("collection_not_found");
        let renamed = app.invoke("rename_collection", json!({ "id": bad, "name": "Dois" }));
        assert_eq!(renamed, gone, "{bad:?}");
        let deleted = app.invoke("delete_collection", json!({ "id": bad }));
        assert_eq!(deleted, gone, "{bad:?}");
        for included in [true, false] {
            assert_eq!(set_book(&app, bad, &book, included), gone, "{bad:?}");
        }
    }
    for included in [true, false] {
        let invalid = set_book(&app, &id, "../x", included);
        assert_eq!(invalid, code("invalid_book_id"));
        assert_eq!(set_book(&app, &id, &missing, included), code("not_found"));
    }
}

#[test]
fn a_removed_book_leaves_the_list_and_comes_back_with_its_notes() {
    let app = start("removed");
    let (book, id) = (add_book(&app, "Dom Casmurro"), create(&app, "Um"));
    set_book(&app, &id, &book, true).unwrap();
    store(&app).remove_book(&book, Annotations::Keep).unwrap();
    assert_eq!(list(&app)[0]["bookIds"], json!([]));
    assert_eq!(set_book(&app, &id, &book, true), code("not_found"));

    let again = store(&app).library.add_book(&new_book("Dom Casmurro"));
    assert_eq!(again.unwrap(), Added::Restored(book.clone()));
    assert_eq!(list(&app)[0]["bookIds"], json!([book]));
}

#[test]
fn collections_are_still_there_after_restarting() {
    let dir = data_dir("collections-restart");
    let app = TestApp::start(&dir);
    let (book, id) = (add_book(&app, "Dom Casmurro"), create(&app, "Um"));
    set_book(&app, &id, &book, true).unwrap();
    let before = list(&app);
    drop(app);
    assert_eq!(list(&TestApp::start(&dir)), before);
}
