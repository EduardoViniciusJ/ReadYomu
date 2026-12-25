mod common;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use serde_json::{Value, json};

const COMMAND: &str = "set_speech_settings";

fn settings() -> Value {
    json!({ "rate": 150, "voices": { "en": "Voice A", "pt": "Voz B" } })
}

#[test]
fn speech_settings_are_saved_and_survive_a_restart() {
    let dir = data_dir("speech-settings");
    let app = TestApp::start(&dir);
    let changed = app
        .invoke(COMMAND, json!({ "settings": settings() }))
        .unwrap();
    assert_eq!(changed["revision"], 1);
    assert_eq!(changed["speech"], settings());
    // Another preference does not undo them.
    app.invoke("set_ui_language", json!({ "language": "en" }))
        .unwrap();

    let again = TestApp::start(&dir).invoke("get_state", json!({})).unwrap();
    assert_eq!(again["speech"], settings());
}

#[test]
fn bad_speech_settings_are_refused_and_change_nothing() {
    let app = TestApp::start(&data_dir("speech-settings-bad"));
    let before = app.invoke("get_state", json!({})).unwrap();
    for bad in [
        json!({ "rate": 49, "voices": {} }),
        json!({ "rate": 301, "voices": {} }),
        json!({ "rate": 100, "voices": { "en-US": "A" } }),
        json!({ "rate": 100, "voices": { "en": "" } }),
        json!({ "rate": 100, "voices": { "en": "v".repeat(201) } }),
    ] {
        let refused = app.invoke(COMMAND, json!({ "settings": bad }));
        assert_eq!(
            refused,
            Err(json!({ "code": "invalid_speech_settings" })),
            "{bad}"
        );
    }
    assert_eq!(app.invoke("get_state", json!({})), Ok(before));
}

#[test]
fn speech_settings_are_denied_to_other_windows_and_origins() {
    let app = TestApp::start(&data_dir("speech-settings-acl"));
    let body = json!({ "settings": settings() });
    let other = app.open("other");
    assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, COMMAND, body.clone()));
    let main = app.main();
    assert_denied_by_acl(app.invoke_from("https://example.com", &main, COMMAND, body));
}
