mod common;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use serde_json::{Value, json};

const COMMAND: &str = "set_comfort_settings";

fn settings() -> Value {
    json!({
        "ruler": { "enabled": true, "height": 48 },
        "warm": { "mode": "schedule", "from": 1320, "to": 360, "intensity": 40 },
        "rest": { "enabled": true, "minutes": 45 }
    })
}

#[test]
fn comfort_settings_are_saved_and_survive_a_restart() {
    let dir = data_dir("comfort-settings");
    let app = TestApp::start(&dir);
    let changed = app
        .invoke(COMMAND, json!({ "settings": settings() }))
        .unwrap();
    assert_eq!(changed["revision"], 1);
    assert_eq!(changed["comfort"], settings());
    // Another preference does not undo them.
    app.invoke("set_ui_language", json!({ "language": "en" }))
        .unwrap();

    let again = TestApp::start(&dir).invoke("get_state", json!({})).unwrap();
    assert_eq!(again["comfort"], settings());
}

#[test]
fn bad_comfort_settings_are_refused_and_change_nothing() {
    let app = TestApp::start(&data_dir("comfort-settings-bad"));
    let before = app.invoke("get_state", json!({})).unwrap();
    for (section, field, value) in [
        ("ruler", "height", json!(97)),
        ("warm", "mode", json!("auto")),
        ("warm", "from", json!(1440)),
        ("warm", "to", json!(-1)),
        ("warm", "intensity", json!(61)),
        ("rest", "minutes", json!(4)),
    ] {
        let mut bad = settings();
        bad[section][field] = value;
        let refused = app.invoke(COMMAND, json!({ "settings": bad }));
        assert_eq!(
            refused,
            Err(json!({ "code": "invalid_comfort_settings" })),
            "{bad}"
        );
    }
    assert_eq!(app.invoke("get_state", json!({})), Ok(before));
}

#[test]
fn comfort_settings_are_denied_to_other_windows_and_origins() {
    let app = TestApp::start(&data_dir("comfort-settings-acl"));
    let body = json!({ "settings": settings() });
    let other = app.open("other");
    assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, COMMAND, body.clone()));
    let main = app.main();
    assert_denied_by_acl(app.invoke_from("https://example.com", &main, COMMAND, body));
}
