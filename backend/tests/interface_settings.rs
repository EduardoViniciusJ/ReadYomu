//! Size of the interface, letter of the terminal, "restore default" and the data folder.

mod common;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use serde_json::{Value, json};

fn state(app: &TestApp) -> Value {
    app.invoke("get_state", json!({})).unwrap()
}

#[test]
fn the_new_preferences_start_at_their_defaults() {
    let app = TestApp::start(&data_dir("interface-defaults"));
    assert_eq!(state(&app)["uiScale"], 100);
    assert_eq!(state(&app)["terminalFontSize"], 13);
}

#[test]
fn the_new_preferences_are_saved_and_survive_a_restart() {
    let dir = data_dir("interface-saved");
    let app = TestApp::start(&dir);
    let scaled = app.invoke("set_ui_scale", json!({ "scale": 125 })).unwrap();
    assert_eq!(scaled["uiScale"], 125);
    let sized = app
        .invoke("set_terminal_font_size", json!({ "size": 17 }))
        .unwrap();
    assert_eq!(sized["terminalFontSize"], 17);
    assert_eq!(sized["revision"], 2);

    let again = state(&TestApp::start(&dir));
    assert_eq!(again["uiScale"], 125);
    assert_eq!(again["terminalFontSize"], 17);
}

#[test]
fn values_out_of_the_limits_are_refused_and_change_nothing() {
    let app = TestApp::start(&data_dir("interface-bad"));
    let before = state(&app);
    for (command, body, code) in [
        ("set_ui_scale", json!({ "scale": 120 }), "invalid_ui_scale"),
        ("set_ui_scale", json!({ "scale": -100 }), "invalid_ui_scale"),
        (
            "set_terminal_font_size",
            json!({ "size": 21 }),
            "invalid_terminal_font_size",
        ),
        (
            "restore_preferences",
            json!({ "section": "data" }),
            "unknown_settings_section",
        ),
    ] {
        let refused = app.invoke(command, body.clone());
        assert_eq!(refused, Err(json!({ "code": code })), "{command} {body}");
    }
    assert_eq!(state(&app), before);
}

#[test]
fn restoring_a_section_is_saved() {
    let dir = data_dir("interface-restore");
    let app = TestApp::start(&dir);
    app.invoke("set_ui_theme", json!({ "theme": "light" }))
        .unwrap();
    app.invoke("set_ui_scale", json!({ "scale": 150 })).unwrap();
    app.invoke("set_ui_language", json!({ "language": "en" }))
        .unwrap();

    let restored = app
        .invoke("restore_preferences", json!({ "section": "appearance" }))
        .unwrap();
    assert_eq!(restored["uiTheme"], "readyomu");
    assert_eq!(restored["uiScale"], 100);
    assert_eq!(restored["uiLanguage"], "en");

    let again = state(&TestApp::start(&dir));
    assert_eq!(again["uiTheme"], "readyomu");
    assert_eq!(again["uiScale"], 100);
}

#[test]
fn a_data_folder_that_cannot_be_opened_is_reported() {
    // A file in the place of the folder: nothing is opened on the screen.
    let dir = data_dir("interface-data-folder");
    std::fs::create_dir_all(&dir).unwrap();
    let blocker = dir.join("file");
    std::fs::write(&blocker, "").unwrap();
    let app = TestApp::start(&blocker);
    let refused = app.invoke("open_data_dir", json!({}));
    assert_eq!(refused, Err(json!({ "code": "data_folder_not_opened" })));
}

#[test]
fn the_new_commands_are_denied_to_other_windows_and_origins() {
    let app = TestApp::start(&data_dir("interface-acl"));
    let other = app.open("other");
    let main = app.main();
    for (command, body) in [
        ("set_ui_scale", json!({ "scale": 125 })),
        ("set_terminal_font_size", json!({ "size": 17 })),
        ("restore_preferences", json!({ "section": "general" })),
        ("open_data_dir", json!({})),
    ] {
        assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, command, body.clone()));
        assert_denied_by_acl(app.invoke_from("https://example.com", &main, command, body));
    }
    assert_eq!(state(&app)["revision"], 0);
}
