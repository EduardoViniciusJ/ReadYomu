use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use serde_json::{Value, json};
use tauri::{
    App, Listener, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

const LOCAL_URL: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};

/// Empty data folder of one test, inside `target/`. Never the user's folder.
fn data_dir(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("ipc-{test}"));
    let _ = fs::remove_dir_all(&dir);
    dir
}

fn start(data_dir: &Path) -> App<MockRuntime> {
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    readyomu_lib::start(app.handle(), data_dir).expect("app starts");
    app
}

fn main_window(app: &App<MockRuntime>) -> WebviewWindow<MockRuntime> {
    app.get_webview_window("main").expect("main window is open")
}

fn open(app: &App<MockRuntime>, label: &str) -> WebviewWindow<MockRuntime> {
    WebviewWindowBuilder::new(app, label, WebviewUrl::default())
        .build()
        .expect("window opens")
}

fn invoke_from(
    url: &str,
    window: &WebviewWindow<MockRuntime>,
    cmd: &str,
    body: Value,
) -> Result<Value, Value> {
    let request = InvokeRequest {
        cmd: cmd.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: url.parse().unwrap(),
        body: InvokeBody::Json(body),
        headers: Default::default(),
        invoke_key: tauri::test::INVOKE_KEY.to_string(),
    };
    get_ipc_response(window, request).map(|response| response.deserialize().unwrap())
}

fn invoke(window: &WebviewWindow<MockRuntime>, cmd: &str, body: Value) -> Result<Value, Value> {
    invoke_from(LOCAL_URL, window, cmd, body)
}

fn assert_denied_by_acl(result: Result<Value, Value>) {
    let error = result.expect_err("must be denied").to_string();
    assert!(error.contains("not allowed"), "not an ACL denial: {error}");
}

#[test]
fn main_window_reads_and_changes_the_state() {
    let app = start(&data_dir("main_window_reads_and_changes_the_state"));
    let main = main_window(&app);

    let state = invoke(&main, "get_state", json!({}));
    assert_eq!(
        state,
        Ok(json!({ "revision": 0, "uiLanguage": "pt-BR", "uiTheme": "dark" }))
    );

    let expected = json!({ "revision": 1, "uiLanguage": "en", "uiTheme": "dark" });
    let changed = invoke(&main, "set_ui_language", json!({ "language": "en" }));
    assert_eq!(changed, Ok(expected.clone()));
    assert_eq!(invoke(&main, "get_state", json!({})), Ok(expected));

    let expected = json!({ "revision": 2, "uiLanguage": "en", "uiTheme": "light" });
    let changed = invoke(&main, "set_ui_theme", json!({ "theme": "light" }));
    assert_eq!(changed, Ok(expected.clone()));
    assert_eq!(invoke(&main, "get_state", json!({})), Ok(expected));
}

#[test]
fn other_windows_are_denied() {
    let app = start(&data_dir("other_windows_are_denied"));
    let other = open(&app, "other");
    assert_denied_by_acl(invoke(&other, "get_state", json!({})));
    assert_denied_by_acl(invoke(
        &other,
        "set_ui_language",
        json!({ "language": "en" }),
    ));
    assert_denied_by_acl(invoke(&other, "set_ui_theme", json!({ "theme": "light" })));
}

#[test]
fn remote_origins_are_denied() {
    let app = start(&data_dir("remote_origins_are_denied"));
    let main = main_window(&app);
    let remote = "https://example.com";
    assert_denied_by_acl(invoke_from(remote, &main, "get_state", json!({})));
    assert_denied_by_acl(invoke_from(
        remote,
        &main,
        "set_ui_language",
        json!({ "language": "en" }),
    ));
    assert_denied_by_acl(invoke_from(
        remote,
        &main,
        "set_ui_theme",
        json!({ "theme": "light" }),
    ));
    let state = invoke(&main, "get_state", json!({})).unwrap();
    assert_eq!(state["revision"], 0);
}

#[test]
fn the_interface_cannot_emit_events() {
    let app = start(&data_dir("the_interface_cannot_emit_events"));
    let main = main_window(&app);
    assert_denied_by_acl(invoke(
        &main,
        "plugin:event|emit",
        json!({ "event": "app-state-changed", "payload": {} }),
    ));
}

#[test]
fn unsupported_language_is_refused_and_changes_nothing() {
    let app = start(&data_dir(
        "unsupported_language_is_refused_and_changes_nothing",
    ));
    let main = main_window(&app);
    let before = invoke(&main, "get_state", json!({})).unwrap();

    let refused = invoke(&main, "set_ui_language", json!({ "language": "xx" }));
    assert_eq!(refused, Err(json!({ "code": "unsupported_language" })));
    assert_eq!(invoke(&main, "get_state", json!({})), Ok(before));
}

#[test]
fn state_event_is_emitted_only_when_the_revision_changes() {
    let app = start(&data_dir(
        "state_event_is_emitted_only_when_the_revision_changes",
    ));
    let main = main_window(&app);
    let events = Arc::new(Mutex::new(Vec::<Value>::new()));
    let sink = events.clone();
    main.listen("app-state-changed", move |event| {
        let payload = serde_json::from_str(event.payload()).unwrap();
        sink.lock().unwrap().push(payload);
    });

    for language in ["en", "en", "xx"] {
        let _ = invoke(&main, "set_ui_language", json!({ "language": language }));
    }

    let expected = vec![json!({ "revision": 1, "uiLanguage": "en", "uiTheme": "dark" })];
    assert_eq!(*events.lock().unwrap(), expected);
}

#[test]
fn unsupported_theme_is_refused_and_changes_nothing() {
    let app = start(&data_dir("unsupported_theme"));
    let main = main_window(&app);
    let before = invoke(&main, "get_state", json!({})).unwrap();

    let refused = invoke(&main, "set_ui_theme", json!({ "theme": "xx" }));
    assert_eq!(refused, Err(json!({ "code": "unsupported_theme" })));
    assert_eq!(invoke(&main, "get_state", json!({})), Ok(before));
}

#[test]
fn choices_survive_a_restart() {
    let dir = data_dir("restart");
    let first = start(&dir);
    let main = main_window(&first);
    invoke(&main, "set_ui_language", json!({ "language": "en" })).unwrap();
    invoke(&main, "set_ui_theme", json!({ "theme": "light" })).unwrap();

    let second = start(&dir);
    let restored = invoke(&main_window(&second), "get_state", json!({}));
    let expected = json!({ "revision": 0, "uiLanguage": "en", "uiTheme": "light" });
    assert_eq!(restored, Ok(expected));
}

#[test]
fn corrupted_preferences_start_with_the_defaults() {
    let dir = data_dir("corrupted");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("preferences.json"), "{ not json").unwrap();
    let app = start(&dir);
    let state = invoke(&main_window(&app), "get_state", json!({}));
    let expected = json!({ "revision": 0, "uiLanguage": "pt-BR", "uiTheme": "dark" });
    assert_eq!(state, Ok(expected));
}

#[test]
fn failed_save_is_reported_but_the_change_stays() {
    let dir = data_dir("failed_save");
    fs::create_dir_all(&dir).unwrap();
    let blocker = dir.join("file");
    fs::write(&blocker, "").unwrap();
    let app = start(&blocker);
    let main = main_window(&app);
    let events = Arc::new(Mutex::new(0));
    let count = events.clone();
    main.listen("app-state-changed", move |_| *count.lock().unwrap() += 1);

    let result = invoke(&main, "set_ui_theme", json!({ "theme": "light" }));
    assert_eq!(result, Err(json!({ "code": "preferences_not_saved" })));
    let state = invoke(&main, "get_state", json!({})).unwrap();
    assert_eq!(state["uiTheme"], "light");
    assert_eq!(*events.lock().unwrap(), 1);
}
