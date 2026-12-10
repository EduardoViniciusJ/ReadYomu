use std::sync::{Arc, Mutex};

use serde_json::{Value, json};
use tauri::{
    App, Listener, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

const LOCAL_URL: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};

fn app() -> App<MockRuntime> {
    readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds")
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
    let app = app();
    let main = open(&app, "main");

    let state = invoke(&main, "get_state", json!({}));
    assert_eq!(state, Ok(json!({ "revision": 0, "uiLanguage": "pt-BR" })));

    let expected = json!({ "revision": 1, "uiLanguage": "en" });
    let changed = invoke(&main, "set_ui_language", json!({ "language": "en" }));
    assert_eq!(changed, Ok(expected.clone()));
    assert_eq!(invoke(&main, "get_state", json!({})), Ok(expected));
}

#[test]
fn other_windows_are_denied() {
    let app = app();
    let other = open(&app, "other");
    assert_denied_by_acl(invoke(&other, "get_state", json!({})));
    assert_denied_by_acl(invoke(
        &other,
        "set_ui_language",
        json!({ "language": "en" }),
    ));
}

#[test]
fn remote_origins_are_denied() {
    let app = app();
    let main = open(&app, "main");
    let remote = "https://example.com";
    assert_denied_by_acl(invoke_from(remote, &main, "get_state", json!({})));
    assert_denied_by_acl(invoke_from(
        remote,
        &main,
        "set_ui_language",
        json!({ "language": "en" }),
    ));
    let state = invoke(&main, "get_state", json!({})).unwrap();
    assert_eq!(state["revision"], 0);
}

#[test]
fn the_interface_cannot_emit_events() {
    let app = app();
    let main = open(&app, "main");
    assert_denied_by_acl(invoke(
        &main,
        "plugin:event|emit",
        json!({ "event": "app-state-changed", "payload": {} }),
    ));
}

#[test]
fn unsupported_language_is_refused_and_changes_nothing() {
    let app = app();
    let main = open(&app, "main");
    let before = invoke(&main, "get_state", json!({})).unwrap();

    let refused = invoke(&main, "set_ui_language", json!({ "language": "xx" }));
    assert_eq!(refused, Err(json!({ "code": "unsupported_language" })));
    assert_eq!(invoke(&main, "get_state", json!({})), Ok(before));
}

#[test]
fn state_event_is_emitted_only_when_the_revision_changes() {
    let app = app();
    let main = open(&app, "main");
    let events = Arc::new(Mutex::new(Vec::<Value>::new()));
    let sink = events.clone();
    main.listen("app-state-changed", move |event| {
        let payload = serde_json::from_str(event.payload()).unwrap();
        sink.lock().unwrap().push(payload);
    });

    for language in ["en", "en", "xx"] {
        let _ = invoke(&main, "set_ui_language", json!({ "language": language }));
    }

    let expected = vec![json!({ "revision": 1, "uiLanguage": "en" })];
    assert_eq!(*events.lock().unwrap(), expected);
}
