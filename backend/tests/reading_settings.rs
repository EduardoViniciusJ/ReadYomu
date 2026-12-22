mod common;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use serde_json::{Value, json};

const COMMAND: &str = "set_reading_settings";

fn settings() -> Value {
    json!({
        "font": "sans",
        "fontSize": 22,
        "lineSpacing": 180,
        "columnWidth": 800,
        "pageTheme": "custom",
        "customColor": "#1e2a3b",
        "columns": "auto",
        "sidePanelWidth": 520,
        "pdfZoom": 125
    })
}

#[test]
fn reading_settings_are_saved_and_survive_a_restart() {
    let dir = data_dir("reading-settings");
    let app = TestApp::start(&dir);
    let changed = app
        .invoke(COMMAND, json!({ "settings": settings() }))
        .unwrap();
    assert_eq!(changed["revision"], 1);
    assert_eq!(changed["readingSettings"], settings());
    // Another preference does not undo them.
    app.invoke("set_ui_language", json!({ "language": "en" }))
        .unwrap();

    let again = TestApp::start(&dir).invoke("get_state", json!({})).unwrap();
    assert_eq!(again["readingSettings"], settings());
    assert_eq!(again["uiLanguage"], "en");
}

#[test]
fn bad_reading_settings_are_refused_and_change_nothing() {
    let app = TestApp::start(&data_dir("reading-settings-bad"));
    let before = app.invoke("get_state", json!({})).unwrap();
    for (field, value) in [
        ("font", json!("Comic Sans")),
        ("fontSize", json!(1_000_000)),
        ("lineSpacing", json!(-1)),
        ("columnWidth", json!(0)),
        ("pageTheme", json!("red")),
        ("customColor", json!("#12345")),
        ("customColor", json!("blue")),
        ("columns", json!("three")),
        ("sidePanelWidth", json!(279)),
        ("sidePanelWidth", json!(2001)),
        ("sidePanelWidth", json!(-360)),
        ("pdfZoom", json!(401)),
    ] {
        let mut bad = settings();
        bad[field] = value;
        let refused = app.invoke(COMMAND, json!({ "settings": bad }));
        assert_eq!(
            refused,
            Err(json!({ "code": "invalid_reading_settings" })),
            "{field}"
        );
    }
    assert_eq!(app.invoke("get_state", json!({})), Ok(before));
}

#[test]
fn reading_settings_are_denied_to_other_windows_and_origins() {
    let app = TestApp::start(&data_dir("reading-settings-acl"));
    let body = json!({ "settings": settings() });
    let other = app.open("other");
    assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, COMMAND, body.clone()));
    let main = app.main();
    assert_denied_by_acl(app.invoke_from("https://example.com", &main, COMMAND, body));
}
