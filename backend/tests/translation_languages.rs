//! The languages of the translation: the one the user corrects for a book and the one
//! to translate to.

mod common;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Added, Annotations, Database, NewBook, Segment, Store, new_id};
use serde_json::{Value, json};
use tauri::Manager;

const SET_BOOK: &str = "set_book_language";
const SET_TARGET: &str = "set_translation_target";

const EN: &str = "The house stood at the end of the street, past the old bridge, and \
    nobody knew who had lived there before. When the night came, the windows seemed to \
    watch whoever walked by, and the children would cross to the other side.";

fn store(app: &TestApp) -> &Store {
    app.0.state::<Database>().inner().store().unwrap()
}

fn add_book(app: &TestApp) -> String {
    let book = NewBook {
        id: new_id(),
        file_hash: "hash of a book".into(),
        format: BookFormat::Pdf,
        title: "Livro".into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    let store = store(app);
    assert_eq!(store.library.add_book(&book).unwrap(), Added::New);
    let segment = Segment {
        text: EN.to_owned(),
        ..Segment::default()
    };
    store.content.save(&book.id, 1, &[segment], &[]).unwrap();
    book.id
}

fn set_book(app: &TestApp, book_id: &str, language: Option<&str>) -> Result<Value, Value> {
    app.invoke(SET_BOOK, json!({ "bookId": book_id, "language": language }))
}

fn language_of(app: &TestApp, book_id: &str) -> Value {
    app.invoke("get_book_language", json!({ "bookId": book_id }))
        .unwrap()
}

fn set_target(app: &TestApp, target: Option<&str>) -> Result<Value, Value> {
    app.invoke(SET_TARGET, json!({ "target": target }))
}

fn target_of(app: &TestApp) -> Value {
    app.invoke("get_state", json!({})).unwrap()["translation"]["target"].clone()
}

fn saved_word(app: &TestApp, book_id: &str) -> Value {
    let body = json!({
        "bookId": book_id, "word": "house", "sentence": "", "translation": null,
        "place": { "segment": 0, "offset": 4, "anchor": { "page": 0, "y": 0.1 } },
        "replace": false,
    });
    app.invoke("save_word", body).unwrap()["word"].clone()
}

#[test]
fn a_corrected_language_stays_with_the_book() {
    let dir = data_dir("book-language-corrected");
    let app = TestApp::start(&dir);
    let book = add_book(&app);
    assert_eq!(set_book(&app, &book, Some("es")), Ok(json!("es")));
    assert_eq!(language_of(&app, &book), json!("es"));
    drop(app);

    let app = TestApp::start(&dir);
    assert_eq!(language_of(&app, &book), json!("es"));
}

#[test]
fn without_a_correction_the_book_says_its_language_again() {
    let app = TestApp::start(&data_dir("book-language-automatic"));
    let book = add_book(&app);
    set_book(&app, &book, Some("ja")).unwrap();
    assert_eq!(set_book(&app, &book, None), Ok(json!("en")));
    assert_eq!(language_of(&app, &book), json!("en"));
}

#[test]
fn only_a_language_of_a_known_book_is_saved() {
    let app = TestApp::start(&data_dir("book-language-refused"));
    let book = add_book(&app);
    for tag in ["", "e", "EN", "en-US", "portuguese", "e1", "../a"] {
        let refused = set_book(&app, &book, Some(tag));
        assert_eq!(
            refused,
            Err(json!({ "code": "translation_invalid_language" })),
            "{tag}"
        );
    }
    assert_eq!(language_of(&app, &book), json!("en"));

    let missing = set_book(&app, &new_id(), Some("es"));
    assert_eq!(missing, Err(json!({ "code": "not_found" })));
    store(&app).remove_book(&book, Annotations::Keep).unwrap();
    let removed = set_book(&app, &book, Some("es"));
    assert_eq!(removed, Err(json!({ "code": "not_found" })));
}

#[test]
fn the_translation_goes_to_the_chosen_language() {
    let dir = data_dir("translation-target");
    let app = TestApp::start(&dir);
    assert_eq!(target_of(&app), Value::Null, "the one of the menus");
    set_target(&app, Some("zh-CN")).unwrap();
    assert_eq!(target_of(&app), json!("zh-CN"));
    for tag in ["xx", "zh", "pt-br-x", "", "<b>"] {
        let refused = set_target(&app, Some(tag));
        assert_eq!(
            refused,
            Err(json!({ "code": "translation_invalid_language" })),
            "{tag}"
        );
    }
    assert_eq!(target_of(&app), json!("zh-CN"));
    set_target(&app, None).unwrap();
    assert_eq!(target_of(&app), Value::Null);
}

#[test]
fn a_saved_word_takes_the_corrected_and_the_chosen_languages() {
    let app = TestApp::start(&data_dir("translation-languages-word"));
    let book = add_book(&app);
    set_book(&app, &book, Some("es")).unwrap();
    set_target(&app, Some("ja")).unwrap();
    let word = saved_word(&app, &book);
    assert_eq!(word["language"], json!("es"));
    assert_eq!(word["toLanguage"], json!("ja"));
}

#[test]
fn only_the_main_window_changes_the_languages() {
    let app = TestApp::start(&data_dir("translation-languages-window"));
    let other = app.open("other");
    for (command, body) in [
        (SET_BOOK, json!({ "bookId": new_id(), "language": "es" })),
        (SET_TARGET, json!({ "target": "es" })),
    ] {
        let refused = app.invoke_from(LOCAL_URL, &other, command, body);
        assert_denied_by_acl(refused);
    }
}
