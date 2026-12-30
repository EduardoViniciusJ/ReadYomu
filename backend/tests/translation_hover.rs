//! The balloon that translates what is under the mouse: turning it on and off.

mod common;

use std::fs;

use common::{LOCAL_URL, assert_denied_by_acl, data_dir, translators::Fakes};
use serde_json::{Value, json};

fn hover(on: bool) -> Value {
    json!({ "on": on })
}

#[test]
fn it_is_on_until_the_user_turns_it_off_and_that_is_kept() {
    let dir = data_dir("hover-restart");
    let fakes = Fakes::default();
    let app = fakes.app(&dir);
    let state = app.invoke("get_state", json!({})).unwrap();
    assert_eq!(state["translation"]["hover"], true);

    let state = app.invoke("set_translation_hover", hover(false)).unwrap();
    assert_eq!(state["translation"]["hover"], false);
    assert_eq!(state["revision"], 1);
    // Nothing changed: nothing to tell.
    let state = app.invoke("set_translation_hover", hover(false)).unwrap();
    assert_eq!(state["revision"], 1);

    let again = fakes.app(&dir);
    let state = again.invoke("get_state", json!({})).unwrap();
    assert_eq!(state["translation"]["hover"], false);
}

#[test]
fn a_file_from_before_opens_with_it_on_and_keeps_the_translator() {
    let dir = data_dir("hover-old-file");
    fs::create_dir_all(&dir).unwrap();
    let old = r#"{ "translation": { "translator": "bing", "onlineNoticeSeen": true } }"#;
    fs::write(dir.join("preferences.json"), old).unwrap();
    let app = Fakes::default().app(&dir);
    let state = app.invoke("get_state", json!({})).unwrap();
    let expected = json!({ "translator": "bing", "onlineNoticeSeen": true, "hover": true });
    assert_eq!(state["translation"], expected);
}

#[test]
fn a_file_edited_by_hand_loses_the_online_choice_but_not_this_one() {
    let dir = data_dir("hover-by-hand");
    fs::create_dir_all(&dir).unwrap();
    let edited = r#"{ "translation": { "translator": "google", "hover": false } }"#;
    fs::write(dir.join("preferences.json"), edited).unwrap();
    let app = Fakes::default().app(&dir);
    let state = app.invoke("get_state", json!({})).unwrap();
    let expected = json!({ "translator": "offline", "onlineNoticeSeen": false, "hover": false });
    assert_eq!(state["translation"], expected);
}

#[test]
fn choosing_a_translator_and_restoring_do_not_turn_it_on() {
    let app = Fakes::default().app(&data_dir("hover-kept"));
    app.invoke("set_translation_hover", hover(false)).unwrap();
    let google = json!({ "translator": "google", "acceptOnline": true });
    let state = app.invoke("set_translator", google).unwrap();
    assert_eq!(state["translation"]["hover"], false);
    let section = json!({ "section": "translation" });
    let state = app.invoke("restore_preferences", section).unwrap();
    assert_eq!(state["translation"]["translator"], "offline");
    assert_eq!(state["translation"]["hover"], false);
}

#[test]
fn anything_but_yes_or_no_is_refused() {
    let app = Fakes::default().app(&data_dir("hover-bad"));
    for bad in [json!("off"), json!(0), Value::Null] {
        let refused = app.invoke("set_translation_hover", json!({ "on": bad }));
        assert!(refused.is_err(), "{bad}");
    }
    assert!(app.invoke("set_translation_hover", json!({})).is_err());
    let state = app.invoke("get_state", json!({})).unwrap();
    assert_eq!(state["revision"], 0);
}

#[test]
fn other_windows_and_origins_cannot_change_it() {
    let app = Fakes::default().app(&data_dir("hover-acl"));
    let (other, main) = (app.open("other"), app.main());
    let command = "set_translation_hover";
    assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, command, hover(false)));
    assert_denied_by_acl(app.invoke_from("https://example.com", &main, command, hover(false)));
}
