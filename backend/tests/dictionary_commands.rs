//! The commands that look up a word and manage the dictionaries.

mod common;

use std::path::{Path, PathBuf};

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir, dictionaries::dictionary};
use serde_json::{Value, json};

const MINE: &str = "0190b2f0-0000-7000-8000-000000000001";

fn ours(dir: &Path) -> PathBuf {
    dir.join("offline").join("en-pt").join("dictionary.sqlite")
}

/// A data folder with ours and an imported one.
fn with_two(test: &str) -> PathBuf {
    let dir = data_dir(test);
    dictionary(&ours(&dir), "Wiktionary")
        .info("license", "CC BY-SA 4.0")
        .info("url", "https://en.wiktionary.org/wiki/{word}#English")
        .entry("bank", "noun", &[["banco", "", ""], ["margem", "", ""]]);
    let mine = dir.join("dictionaries").join(format!("{MINE}.sqlite"));
    dictionary(&mine, "Mine").entry("bank", "noun", &[["beira", "", ""]]);
    dir
}

fn bank() -> Value {
    json!({ "word": "Bank", "from": "en", "to": "pt-BR", "translation": null })
}

fn names(found: &Value) -> Vec<&str> {
    let found = found.as_array().unwrap().iter();
    found
        .map(|one| one["credit"]["name"].as_str().unwrap())
        .collect()
}

fn code(result: Result<Value, Value>) -> String {
    result.expect_err("refused")["code"]
        .as_str()
        .unwrap()
        .to_owned()
}

fn set(app: &TestApp, id: &str, enabled: bool) -> Result<Value, Value> {
    app.invoke(
        "set_dictionary_enabled",
        json!({ "id": id, "enabled": enabled }),
    )
}

#[test]
fn a_word_is_looked_up_and_the_sense_of_the_sentence_pointed_out() {
    let app = TestApp::start(&with_two("dictionary-commands-look-up"));
    let found = app.invoke("look_up_word", bank()).unwrap();
    assert_eq!(names(&found), ["Mine", "Wiktionary"]);
    let sense = |text: &str| json!({ "text": text, "hint": null, "region": null });
    let expected = json!({
        "word": "Bank",
        "base": null,
        "credit": {
            "name": "Wiktionary",
            "license": "CC BY-SA 4.0",
            "url": "https://en.wiktionary.org/wiki/bank#English"
        },
        "entries": [{
            "pos": "noun",
            "ipa": "/x/",
            "senses": [sense("banco"), sense("margem")],
            "note": null
        }],
        "chosen": null
    });
    assert_eq!(found[1], expected);

    let mut body = bank();
    body["translation"] = json!("Ele dormiu na margem do rio.");
    let found = app.invoke("look_up_word", body).unwrap();
    assert_eq!(found[0]["chosen"], Value::Null);
    assert_eq!(found[1]["chosen"], json!({ "entry": 0, "sense": 1 }));
}

#[test]
fn without_dictionaries_nothing_is_found_and_nothing_fails() {
    let app = TestApp::start(&data_dir("dictionary-commands-none"));
    assert_eq!(app.invoke("look_up_word", bank()), Ok(json!([])));
    assert_eq!(app.invoke("list_dictionaries", json!({})), Ok(json!([])));
}

#[test]
fn bad_words_and_languages_are_refused() {
    let app = TestApp::start(&data_dir("dictionary-commands-bad"));
    for (field, value, expected) in [
        ("word", json!("  "), "translation_text_empty"),
        ("word", json!("a".repeat(256)), "translation_too_long"),
        ("word", json!("a".repeat(100_000)), "translation_too_long"),
        ("from", json!("english"), "translation_invalid_language"),
        ("to", json!(""), "translation_invalid_language"),
    ] {
        let mut body = bank();
        body[field] = value;
        assert_eq!(code(app.invoke("look_up_word", body)), expected, "{field}");
    }
    let languages = json!({ "from": "../x", "to": "pt" });
    let refused = code(app.invoke("import_dictionary", languages));
    assert_eq!(refused, "translation_invalid_language");
}

#[test]
fn the_list_says_where_each_one_comes_from() {
    let app = TestApp::start(&with_two("dictionary-commands-list"));
    let expected = json!([
        {
            "id": MINE, "name": "Mine", "license": null, "url": null,
            "from": "en", "to": "pt", "words": 1, "enabled": true, "ours": false
        },
        {
            "id": "en-pt", "name": "Wiktionary", "license": "CC BY-SA 4.0",
            "url": "https://en.wiktionary.org/",
            "from": "en", "to": "pt", "words": 1, "enabled": true, "ours": true
        }
    ]);
    assert_eq!(app.invoke("list_dictionaries", json!({})), Ok(expected));
}

#[test]
fn one_turned_off_does_not_answer_also_after_opening_again() {
    let dir = with_two("dictionary-commands-off");
    let app = TestApp::start(&dir);
    let state = set(&app, "en-pt", false).unwrap();
    assert_eq!(state["dictionariesOff"], json!(["en-pt"]));
    assert_eq!(
        names(&app.invoke("look_up_word", bank()).unwrap()),
        ["Mine"]
    );
    drop(app);

    let app = TestApp::start(&dir);
    assert_eq!(
        names(&app.invoke("look_up_word", bank()).unwrap()),
        ["Mine"]
    );
    let list = app.invoke("list_dictionaries", json!({})).unwrap();
    assert_eq!(
        (&list[0]["enabled"], &list[1]["enabled"]),
        (&json!(true), &json!(false))
    );
    set(&app, "en-pt", true).unwrap();
    let found = app.invoke("look_up_word", bank()).unwrap();
    assert_eq!(names(&found), ["Mine", "Wiktionary"]);
}

#[test]
fn only_a_dictionary_that_is_there_is_turned_off_or_removed() {
    let app = TestApp::start(&with_two("dictionary-commands-unknown"));
    for id in ["", "x", "../en-pt", "en-pt.sqlite"] {
        assert_eq!(code(set(&app, id, false)), "dictionary_not_found", "{id}");
    }
    for id in ["x", "en-pt"] {
        let refused = app.invoke("remove_dictionary", json!({ "id": id }));
        assert_eq!(code(refused), "dictionary_not_found", "{id}");
    }
}

#[test]
fn removing_one_forgets_that_it_was_off() {
    let app = TestApp::start(&with_two("dictionary-commands-remove"));
    set(&app, MINE, false).unwrap();
    app.invoke("remove_dictionary", json!({ "id": MINE }))
        .unwrap();
    let state = app.invoke("get_state", json!({})).unwrap();
    assert_eq!(state["dictionariesOff"], json!([]));
    assert_eq!(
        names(&app.invoke("look_up_word", bank()).unwrap()),
        ["Wiktionary"]
    );
}

#[test]
fn removing_the_package_takes_our_dictionary_away() {
    let dir = with_two("dictionary-commands-package");
    let app = TestApp::start(&dir);
    app.invoke("look_up_word", bank()).unwrap();
    app.invoke("remove_offline_package", json!({ "id": "en-pt" }))
        .unwrap();
    assert!(!ours(&dir).exists());
    assert_eq!(
        names(&app.invoke("look_up_word", bank()).unwrap()),
        ["Mine"]
    );
}

#[test]
fn no_other_window_reaches_the_dictionaries() {
    let app = TestApp::start(&with_two("dictionary-commands-window"));
    let other = app.open("other");
    for (command, body) in [
        ("look_up_word", bank()),
        ("list_dictionaries", json!({})),
        ("import_dictionary", json!({ "from": "en", "to": "pt" })),
        ("remove_dictionary", json!({ "id": MINE })),
        (
            "set_dictionary_enabled",
            json!({ "id": MINE, "enabled": false }),
        ),
    ] {
        assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, command, body));
    }
}
