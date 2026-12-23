//! The choices of the Settings screen: asking for updates when the app opens,
//! and whether this build can update at all.

mod common;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use serde_json::{Value, json};
use std::fs;
use tauri::test::mock_builder;

const KEY: &str = "untrusted comment: test key\nRWQ=";

/// An app whose `tauri.conf.json` carries the given public key.
fn start_with_key(data_dir: &std::path::Path, key: &str) -> TestApp {
    let mut context = tauri::generate_context!();
    context
        .config_mut()
        .plugins
        .0
        .insert("updater".into(), json!({ "pubkey": key, "endpoints": [] }));
    let app = readyomu_lib::builder(mock_builder())
        .build(context)
        .expect("app builds");
    readyomu_lib::start(app.handle(), data_dir).expect("app starts");
    TestApp(app)
}

fn saved(dir: &std::path::Path) -> Value {
    let text = fs::read_to_string(dir.join("preferences.json")).unwrap();
    serde_json::from_str(&text).unwrap()
}

#[test]
fn updates_are_checked_until_the_user_turns_it_off() {
    let dir = data_dir("settings-check");
    let app = TestApp::start(&dir);
    let state = app.invoke("get_state", json!({})).unwrap();
    assert_eq!(state["checkUpdates"], true, "on by default");
    let off = app.invoke("set_check_updates", json!({ "enabled": false }));
    assert_eq!(off.unwrap()["checkUpdates"], false);
    assert_eq!(saved(&dir)["check_updates"], false);
    let on = app.invoke("set_check_updates", json!({ "enabled": true }));
    assert_eq!(on.unwrap()["checkUpdates"], true);
}

#[test]
fn the_choice_survives_a_restart() {
    let dir = data_dir("settings-restart");
    TestApp::start(&dir)
        .invoke("set_check_updates", json!({ "enabled": false }))
        .unwrap();
    let state = TestApp::start(&dir).invoke("get_state", json!({})).unwrap();
    assert_eq!(state["checkUpdates"], false);
}

#[test]
fn an_older_preferences_file_keeps_checking() {
    let dir = data_dir("settings-old-file");
    fs::create_dir_all(&dir).unwrap();
    let old = r#"{ "ui_language": "en", "ui_theme": "light" }"#;
    fs::write(dir.join("preferences.json"), old).unwrap();
    let state = TestApp::start(&dir).invoke("get_state", json!({})).unwrap();
    assert_eq!(state["checkUpdates"], true);
}

#[test]
fn a_choice_that_is_not_a_boolean_is_refused() {
    let app = TestApp::start(&data_dir("settings-not-boolean"));
    for enabled in [json!("no"), json!(0), Value::Null] {
        let result = app.invoke("set_check_updates", json!({ "enabled": enabled }));
        assert!(result.is_err(), "{enabled} must be refused");
    }
    let state = app.invoke("get_state", json!({})).unwrap();
    assert_eq!(state["checkUpdates"], true, "nothing changed");
}

#[test]
fn updates_are_not_enabled_without_a_public_key() {
    let app = TestApp::start(&data_dir("settings-no-key"));
    assert_eq!(app.invoke("updates_enabled", json!({})), Ok(json!(false)));
    let blank = start_with_key(&data_dir("settings-blank-key"), "");
    assert_eq!(blank.invoke("updates_enabled", json!({})), Ok(json!(false)));
}

#[test]
fn updates_are_enabled_with_a_public_key() {
    let app = start_with_key(&data_dir("settings-key"), KEY);
    assert_eq!(app.invoke("updates_enabled", json!({})), Ok(json!(true)));
}

#[test]
fn only_the_local_main_window_changes_the_choices() {
    let app = TestApp::start(&data_dir("settings-acl"));
    let other = app.open("other");
    for (cmd, body) in [
        ("set_check_updates", json!({ "enabled": false })),
        ("updates_enabled", json!({})),
    ] {
        assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, cmd, body.clone()));
        let main = app.main();
        assert_denied_by_acl(app.invoke_from("https://example.com", &main, cmd, body));
    }
    let state = app.invoke("get_state", json!({})).unwrap();
    assert_eq!(state["checkUpdates"], true);
}
