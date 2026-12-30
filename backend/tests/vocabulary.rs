//! The words the user saves to study: the commands of the window and what stays in the
//! database.

mod common;

use std::{fs, path::PathBuf};

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Added, Annotations, Database, NewBook, Store, new_id};
use readyomu_lib::vocabulary_export::export;
use serde_json::{Value, json};
use tauri::Manager;

const CFI: &str = "epubcfi(/6/4!/4/2,/1:0,/1:9)";

fn store(app: &TestApp) -> &Store {
    app.0.state::<Database>().inner().store().unwrap()
}

fn add_book(app: &TestApp, title: &str, language: &str) -> String {
    let book = NewBook {
        id: new_id(),
        file_hash: format!("hash of {title}"),
        format: BookFormat::Epub,
        title: title.into(),
        author: None,
        language: Some(language.into()),
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    assert_eq!(store(app).library.add_book(&book).unwrap(), Added::New);
    book.id
}

fn start(test: &str) -> (TestApp, String) {
    let app = TestApp::start(&data_dir(&format!("vocabulary-{test}")));
    let book = add_book(&app, "Dune", "en");
    (app, book)
}

fn place() -> Value {
    json!({ "segment": 1, "offset": 4, "anchor": { "cfi": CFI } })
}

fn saving(book: &str, word: &str, sentence: &str, replace: bool) -> Value {
    json!({
        "bookId": book, "word": word, "sentence": sentence, "translation": null,
        "place": place(), "replace": replace,
    })
}

fn save(app: &TestApp, book: &str, word: &str, sentence: &str) -> Value {
    app.invoke("save_word", saving(book, word, sentence, false))
        .unwrap()
}

fn list(app: &TestApp) -> Vec<Value> {
    let listed = app.invoke("list_words", json!({})).unwrap();
    listed.as_array().unwrap().clone()
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

#[test]
fn a_saved_word_keeps_its_sentence_book_and_place() {
    let (app, book) = start("save");
    let saved = save(&app, &book, " “Spice,” ", "The spice\n must flow.");
    assert_eq!(saved["status"], "saved");
    let words = list(&app);
    assert_eq!(words.len(), 1);
    let word = &words[0];
    assert_eq!(word, &saved["word"]);
    assert_eq!(word["word"], "Spice");
    assert_eq!(word["sentence"], "The spice must flow.");
    assert_eq!(word["translation"], "");
    assert_eq!(word["language"], "en");
    assert_eq!(word["toLanguage"], "pt-BR");
    assert_eq!(word["bookId"], book.as_str());
    assert_eq!(word["bookTitle"], "Dune");
    assert_eq!((&word["segment"], &word["offset"]), (&json!(1), &json!(4)));
    assert_eq!(word["anchor"], json!({ "cfi": CFI }));
    assert_eq!(word["learned"], false);
}

#[test]
fn the_same_word_is_one_entry_until_the_user_asks_to_replace_it() {
    let (app, book) = start("twice");
    let first = save(&app, &book, "spice", "The spice must flow.");
    let again = save(&app, &book, "Spice", "Spice is life.");
    assert_eq!(again["status"], "exists");
    assert_eq!(again["word"], first["word"]);

    let replaced = app
        .invoke("save_word", saving(&book, "Spice", "Spice is life.", true))
        .unwrap();
    assert_eq!(replaced["status"], "replaced");
    assert_eq!(replaced["word"]["id"], first["word"]["id"]);
    assert_eq!(replaced["word"]["sentence"], "Spice is life.");
    assert_eq!(list(&app).len(), 1);

    // In a book of another language it is another word.
    let other = add_book(&app, "Duna", "pt");
    assert_eq!(save(&app, &other, "spice", "")["status"], "saved");
    assert_eq!(list(&app).len(), 2);
}

#[test]
fn a_translation_that_comes_later_fills_an_empty_one_only() {
    let (app, book) = start("later-translation");
    save(&app, &book, "spice", "The spice must flow.");
    let mut body = saving(&book, "spice", "The spice must flow.", false);
    body["translation"] = json!("especiaria");
    let filled = app.invoke("save_word", body.clone()).unwrap();
    assert_eq!(filled["word"]["translation"], "especiaria");
    body["translation"] = json!("tempero");
    let kept = app.invoke("save_word", body).unwrap();
    assert_eq!(kept["word"]["translation"], "especiaria");
}

#[test]
fn a_word_is_corrected_learned_and_deleted() {
    let (app, book) = start("edit");
    let saved = save(&app, &book, "spice", "The spice");
    let id = &saved["word"]["id"];
    let body =
        json!({ "id": id, "translation": " especiaria ", "sentence": "The spice must flow." });
    let updated = app.invoke("update_word", body).unwrap();
    assert_eq!(updated["translation"], "especiaria");
    assert_eq!(updated["sentence"], "The spice must flow.");
    assert!(updated["updatedAt"].as_i64() > saved["word"]["updatedAt"].as_i64());

    let learn = |learned: bool| {
        let body = json!({ "id": id, "learned": learned });
        app.invoke("set_word_learned", body).unwrap()
    };
    let learned = learn(true);
    assert_eq!(learned["learned"], true);
    // Learning is not a change of the card.
    assert_eq!(learned["updatedAt"], updated["updatedAt"]);
    assert_eq!(learn(false)["learned"], false);

    app.invoke("delete_word", json!({ "id": id })).unwrap();
    assert!(list(&app).is_empty());
    let gone = app.invoke("delete_word", json!({ "id": id }));
    assert_eq!(gone, code("not_found"));
}

#[test]
fn removing_a_book_keeps_its_words_with_nowhere_to_go_back_to() {
    for (test, annotations) in [("keep", Annotations::Keep), ("delete", Annotations::Delete)] {
        let (app, book) = start(&format!("remove-{test}"));
        save(&app, &book, "spice", "The spice must flow.");
        store(&app).remove_book(&book, annotations).unwrap();
        let words = list(&app);
        assert_eq!(words.len(), 1, "{test}");
        assert_eq!(words[0]["bookId"], Value::Null, "{test}");
        assert_eq!(words[0]["bookTitle"], "Dune", "{test}");
    }
}

#[test]
fn bad_input_is_refused_with_its_code_and_nothing_is_saved() {
    let (app, book) = start("bad-input");
    let refused = |field: &str, value: Value| {
        let mut body = saving(&book, "spice", "The spice", false);
        body[field] = value;
        app.invoke("save_word", body)
    };
    assert_eq!(refused("word", json!("...")), code("invalid_word"));
    assert_eq!(
        refused("word", json!("a".repeat(81))),
        code("word_too_long")
    );
    assert_eq!(
        refused("sentence", json!("a".repeat(1001))),
        code("word_sentence_too_long")
    );
    assert_eq!(
        refused("translation", json!("a".repeat(1001))),
        code("word_translation_too_long")
    );
    let outside = json!({ "segment": 1, "offset": 4, "anchor": { "page": 1, "y": 0.5 } });
    assert_eq!(refused("place", outside), code("invalid_anchor"));
    assert_eq!(refused("bookId", json!(new_id())), code("not_found"));
    assert!(list(&app).is_empty());
}

#[test]
fn another_window_cannot_reach_the_words() {
    let (app, book) = start("window");
    let other = app.open("other");
    for (command, body) in [
        ("save_word", saving(&book, "spice", "", false)),
        ("list_words", json!({})),
        (
            "update_word",
            json!({ "id": book, "translation": "", "sentence": "" }),
        ),
        ("set_word_learned", json!({ "id": book, "learned": true })),
        ("delete_word", json!({ "id": book })),
        ("export_vocabulary", json!({ "onlyNew": false })),
    ] {
        let answer = app.invoke_from(LOCAL_URL, &other, command, body);
        assert_denied_by_acl(answer);
    }
}

// --- The file for Anki ---

fn export_to(app: &TestApp, only_new: bool, path: Option<PathBuf>) -> Result<Option<usize>, &str> {
    export(&store(app).library, only_new, |name| {
        assert_eq!(name, "readyomu-vocabulary.txt");
        path
    })
}

#[test]
fn the_words_count_as_exported_only_when_the_file_was_written() {
    let (app, book) = start("export-written");
    save(&app, &book, "spice", "The spice must flow.");
    let dir = data_dir("vocabulary-export-written-files");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("words.txt");

    // Given up, and a folder that is not there.
    assert_eq!(export_to(&app, true, None), Ok(None));
    let missing = dir.join("missing").join("words.txt");
    assert_eq!(
        export_to(&app, true, Some(missing)),
        Err("vocabulary_not_saved")
    );

    assert_eq!(export_to(&app, true, Some(path.clone())), Ok(Some(1)));
    let file = fs::read_to_string(&path).unwrap();
    assert!(file.starts_with("#separator:tab\n"), "{file}");
    assert!(
        file.contains("<b>spice</b><br><br>The spice must flow."),
        "{file}"
    );
}

#[test]
fn only_new_takes_what_was_added_or_corrected_and_is_not_learned() {
    let (app, book) = start("export-new");
    let spice = save(&app, &book, "spice", "The spice")["word"]["id"].clone();
    let worm = save(&app, &book, "worm", "The worm")["word"]["id"].clone();
    let dir = data_dir("vocabulary-export-new-files");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("words.txt");
    let exported = |only_new| export_to(&app, only_new, Some(path.clone()));
    let learn = |id: &Value| {
        let body = json!({ "id": id, "learned": true });
        app.invoke("set_word_learned", body).unwrap()
    };

    assert_eq!(exported(true), Ok(Some(2)));
    // Nothing new: there is no dialog to answer.
    let asked = export(&store(&app).library, true, |_| panic!("no dialog"));
    assert_eq!(asked, Ok(Some(0)));

    let body = json!({ "id": spice, "translation": "especiaria", "sentence": "The spice" });
    app.invoke("update_word", body).unwrap();
    assert_eq!(exported(true), Ok(Some(1)));
    let file = fs::read_to_string(&path).unwrap();
    assert!(file.contains(spice.as_str().unwrap()), "{file}");
    assert!(!file.contains(worm.as_str().unwrap()), "{file}");

    learn(&worm);
    let body = json!({ "id": worm, "translation": "verme", "sentence": "The worm" });
    app.invoke("update_word", body).unwrap();
    assert_eq!(exported(true), Ok(Some(0)));
    assert_eq!(exported(false), Ok(Some(2)));
}
