mod common;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Annotations, Database, NewBook, Segment, Store, new_id};
use serde_json::{Value, json};
use tauri::Manager;

const COMMAND: &str = "get_book_language";
const GENDERS: &str = "get_voice_genders";

const EN: &str = "The house stood at the end of the street, past the old bridge, and \
    nobody knew who had lived there before. When the night came, the windows seemed to \
    watch whoever walked by, and the children would cross to the other side.";

fn store(app: &TestApp) -> &Store {
    app.0
        .state::<Database>()
        .inner()
        .store()
        .expect("databases open")
}

/// Adds a book with these pages straight to the databases.
fn add_book(app: &TestApp, declared: Option<&str>, pages: &[&str]) -> String {
    let id = new_id();
    let book = NewBook {
        id: id.clone(),
        file_hash: id.clone(),
        format: BookFormat::Pdf,
        title: "Livro".into(),
        author: None,
        language: declared.map(str::to_owned),
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    let store = store(app);
    store.library.add_book(&book).unwrap();
    let segments: Vec<Segment> = pages
        .iter()
        .map(|text| Segment {
            text: (*text).to_owned(),
            ..Segment::default()
        })
        .collect();
    store.content.save(&id, 1, &segments, &[]).unwrap();
    id
}

fn language_of(app: &TestApp, book_id: &str) -> Result<Value, Value> {
    app.invoke(COMMAND, json!({ "bookId": book_id }))
}

#[test]
fn the_language_comes_from_the_text_of_the_book() {
    let app = TestApp::start(&data_dir("book-language-text"));
    let undeclared = add_book(&app, None, &[EN, EN]);
    assert_eq!(language_of(&app, &undeclared), Ok(json!("en")));
    let wrong = add_book(&app, Some("pt"), &[EN]);
    assert_eq!(language_of(&app, &wrong), Ok(json!("en")));
}

#[test]
fn a_book_without_text_keeps_its_declared_language() {
    let app = TestApp::start(&data_dir("book-language-declared"));
    let scanned = add_book(&app, Some("en-US"), &["", ""]);
    assert_eq!(language_of(&app, &scanned), Ok(json!("en")));
    let silent = add_book(&app, None, &[""]);
    assert_eq!(language_of(&app, &silent), Ok(Value::Null));
}

#[test]
fn unknown_and_removed_books_have_no_language() {
    let app = TestApp::start(&data_dir("book-language-missing"));
    let removed = add_book(&app, Some("en"), &[EN]);
    store(&app)
        .remove_book(&removed, Annotations::Keep)
        .unwrap();
    for id in [new_id(), "x".repeat(10_000), removed] {
        let refused = language_of(&app, &id);
        assert_eq!(refused, Err(json!({ "code": "not_found" })), "{:.40}", id);
    }
}

#[test]
fn the_voice_genders_are_only_male_or_female() {
    let app = TestApp::start(&data_dir("voice-genders"));
    let genders = app.invoke(GENDERS, json!({})).unwrap();
    for gender in genders.as_object().expect("a map of voices").values() {
        assert!(gender == "male" || gender == "female", "{gender}");
    }
}

#[test]
fn speech_questions_are_denied_to_other_windows_and_origins() {
    let app = TestApp::start(&data_dir("speech-questions-acl"));
    let body = json!({ "bookId": new_id() });
    let other = app.open("other");
    let main = app.main();
    for command in [COMMAND, GENDERS] {
        assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, command, body.clone()));
        let site = app.invoke_from("https://example.com", &main, command, body.clone());
        assert_denied_by_acl(site);
    }
}
