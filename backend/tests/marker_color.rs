mod common;

use std::fs;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use serde_json::{Value, json};

const COMMAND: &str = "set_marker_color";

fn state(app: &TestApp) -> Value {
    app.invoke("get_state", json!({})).unwrap()
}

#[test]
fn the_marker_color_starts_yellow() {
    let app = TestApp::start(&data_dir("marker-color-default"));
    assert_eq!(state(&app)["markerColor"], "yellow");
}

#[test]
fn the_marker_color_is_saved_and_survives_a_restart() {
    let dir = data_dir("marker-color");
    let app = TestApp::start(&dir);
    let changed = app.invoke(COMMAND, json!({ "color": "green" })).unwrap();
    assert_eq!(changed["revision"], 1);
    assert_eq!(changed["markerColor"], "green");
    // The same color again is not a change.
    let same = app.invoke(COMMAND, json!({ "color": "green" })).unwrap();
    assert_eq!(same["revision"], 1);

    assert_eq!(state(&TestApp::start(&dir))["markerColor"], "green");
}

#[test]
fn an_unknown_color_is_refused_and_changes_nothing() {
    let app = TestApp::start(&data_dir("marker-color-bad"));
    let before = state(&app);
    for bad in ["red", "Green", ""] {
        assert_eq!(
            app.invoke(COMMAND, json!({ "color": bad })),
            Err(json!({ "code": "invalid_color" })),
            "{bad}"
        );
    }
    assert_eq!(state(&app), before);
}

#[test]
fn the_marker_color_is_denied_to_other_windows_and_origins() {
    let app = TestApp::start(&data_dir("marker-color-acl"));
    let body = json!({ "color": "green" });
    let other = app.open("other");
    assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, COMMAND, body.clone()));
    let main = app.main();
    assert_denied_by_acl(app.invoke_from("https://example.com", &main, COMMAND, body));
}

#[test]
fn restoring_the_defaults_keeps_the_marker_color() {
    let app = TestApp::start(&data_dir("marker-color-restore"));
    app.invoke(COMMAND, json!({ "color": "pink" })).unwrap();
    for section in ["general", "appearance", "reading", "voice", "ai"] {
        app.invoke("restore_preferences", json!({ "section": section }))
            .unwrap();
    }
    assert_eq!(state(&app)["markerColor"], "pink");
}

#[test]
fn preferences_saved_before_the_marker_color_still_open() {
    let dir = data_dir("marker-color-old-file");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("preferences.json"), r#"{ "ui_language": "en" }"#).unwrap();
    let loaded = state(&TestApp::start(&dir));
    assert_eq!(loaded["uiLanguage"], "en");
    assert_eq!(loaded["markerColor"], "yellow");
}
