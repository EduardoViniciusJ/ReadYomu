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

fn snapshot(revision: u32, language: &str, theme: &str) -> Value {
    json!({
        "revision": revision,
        "uiLanguage": language,
        "uiTheme": theme,
        "dailyGoalMinutes": null,
        "terminalNoticeSeen": false,
        "checkUpdates": true,
        "uiScale": 100,
        "terminalFontSize": 13,
        "markerColor": "yellow",
        "translation": { "translator": "offline", "onlineNoticeSeen": false, "hover": true },
        "dictionariesOff": [],
        "speech": { "rate": 100, "voices": {} },
        "comfort": {
            "ruler": { "enabled": false, "height": 40 },
            "warm": { "mode": "off", "from": 1200, "to": 420, "intensity": 30 },
            "rest": { "enabled": false, "minutes": 25 }
        },
        "ai": {
            "last": null,
            "paths": { "claude": null, "codex": null, "opencode": null }
        },
        "readingSettings": {
            "font": "serif",
            "fontSize": 18,
            "lineSpacing": 160,
            "columnWidth": 680,
            "pageTheme": "light",
            "customColor": "#dbe7f0",
            "columns": "one",
            "sidePanelWidth": 360,
            "fontWeight": 400,
            "pageMargin": 48,
            "textFlow": "pages",
            "clickToTurn": true,
            "pdfFit": "page",
            "pdfPages": "auto",
            "pdfFlow": "scroll",
            "pdfTheme": "light",
            "pdfKeepImages": true,
            "pdfZoom": 100,
            "speedReadingWpm": 250,
            "lineMode": "off",
            "lineGradient": "blue",
            "lineTrio": ["#1d4ed8", "#9a3412", "#15803d"],
            "barsAlwaysVisible": false
        }
    })
}

#[test]
fn main_window_reads_and_changes_the_state() {
    let app = start(&data_dir("main_window_reads_and_changes_the_state"));
    let main = main_window(&app);

    let state = invoke(&main, "get_state", json!({}));
    assert_eq!(state, Ok(snapshot(0, "pt-BR", "readyomu")));

    let expected = snapshot(1, "en", "readyomu");
    let changed = invoke(&main, "set_ui_language", json!({ "language": "en" }));
    assert_eq!(changed, Ok(expected.clone()));
    assert_eq!(invoke(&main, "get_state", json!({})), Ok(expected));

    let expected = snapshot(2, "en", "light");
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
fn the_dialog_plugin_can_only_open_files() {
    let app = start(&data_dir("dialog"));
    let main = main_window(&app);
    for command in ["save", "message"] {
        let denied = invoke(&main, &format!("plugin:dialog|{command}"), json!({}));
        assert_denied_by_acl(denied);
    }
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

    let expected = vec![snapshot(1, "en", "readyomu")];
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
    let expected = snapshot(0, "en", "light");
    assert_eq!(restored, Ok(expected));
}

#[test]
fn every_theme_survives_a_restart() {
    let dir = data_dir("restart_themes");
    for theme in ["blue", "light", "system", "dark", "readyomu"] {
        let changed = invoke(
            &main_window(&start(&dir)),
            "set_ui_theme",
            json!({ "theme": theme }),
        );
        assert_eq!(changed.unwrap()["uiTheme"], theme);
        let state = invoke(&main_window(&start(&dir)), "get_state", json!({})).unwrap();
        assert_eq!(state["uiTheme"], theme);
    }
}

#[test]
fn corrupted_preferences_start_with_the_defaults() {
    let dir = data_dir("corrupted");
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("preferences.json"), "{ not json").unwrap();
    let app = start(&dir);
    let state = invoke(&main_window(&app), "get_state", json!({}));
    let expected = snapshot(0, "pt-BR", "readyomu");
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

/// Collects the `import-progress` events until `done` of them end the import.
fn import_events(main: &WebviewWindow<MockRuntime>) -> std::sync::mpsc::Receiver<Value> {
    let (sender, receiver) = std::sync::mpsc::channel();
    main.listen("import-progress", move |event| {
        let payload = serde_json::from_str(event.payload()).unwrap();
        let _ = sender.send(payload);
    });
    receiver
}

fn next_final(events: &std::sync::mpsc::Receiver<Value>) -> Value {
    let timeout = std::time::Duration::from_secs(20);
    loop {
        let event = events.recv_timeout(timeout).expect("import finishes");
        if !["queued", "reading"].contains(&event["status"].as_str().unwrap()) {
            return event;
        }
    }
}

#[test]
fn main_window_imports_files_in_the_background() {
    let dir = data_dir("main_window_imports_files");
    let sources = dir.join("sources");
    fs::create_dir_all(&sources).unwrap();
    let txt = sources.join("Notas.txt");
    fs::write(&txt, "Coração").unwrap();
    let broken = sources.join("broken.epub");
    fs::write(&broken, "not a zip").unwrap();
    let app = start(&dir);
    let main = main_window(&app);
    let events = import_events(&main);

    let paths = json!({ "paths": [txt, broken, txt] });
    let tickets = invoke(&main, "import_files", paths).expect("files are queued");
    let tickets: Vec<u64> = serde_json::from_value(tickets).unwrap();
    assert_eq!(tickets.len(), 3);

    let first = next_final(&events);
    assert_eq!(first["ticket"], tickets[0]);
    assert_eq!(first["fileName"], "Notas.txt");
    assert_eq!(first["status"], "imported");
    let book_id = first["bookId"].as_str().unwrap().to_owned();

    let second = next_final(&events);
    assert_eq!(second["status"], "failed");
    assert_eq!(second["code"], "invalid_book");
    assert_eq!(second["bookId"], Value::Null);

    let third = next_final(&events);
    assert_eq!(third["status"], "already_there");
    assert_eq!(third["bookId"], book_id.as_str());
    assert_eq!(third["pending"], 0);

    let database = app.state::<readyomu_lib::store::Database>();
    let books = database.store().unwrap().library.books().unwrap();
    assert_eq!(books.len(), 1);
    assert_eq!(books[0].title, "Notas");
}

#[test]
fn invalid_import_paths_are_refused_before_queuing() {
    let app = start(&data_dir("invalid_import_paths"));
    let main = main_window(&app);
    let refused = |paths: Value| invoke(&main, "import_files", json!({ "paths": paths }));
    assert_eq!(
        refused(json!(["relative.epub"])),
        Err(json!({ "code": "invalid_path" }))
    );
    assert_eq!(refused(json!([])), Err(json!({ "code": "invalid_path" })));
    let mobi = std::env::temp_dir().join("book.mobi");
    assert_eq!(
        refused(json!([mobi])),
        Err(json!({ "code": "unsupported_format" }))
    );
}

#[test]
fn import_is_denied_to_other_windows_and_origins() {
    let app = start(&data_dir("import_is_denied"));
    let paths = json!({ "paths": [std::env::temp_dir().join("a.txt")] });
    let other = open(&app, "other");
    assert_denied_by_acl(invoke(&other, "import_files", paths.clone()));
    let main = main_window(&app);
    assert_denied_by_acl(invoke_from(
        "https://example.com",
        &main,
        "import_files",
        paths,
    ));
}

/// Without the author's public key, there is nothing to offer and nothing to install.
#[test]
fn updates_are_off_without_a_public_key() {
    let app = start(&data_dir("updates_are_off_without_a_public_key"));
    let main = main_window(&app);
    assert_eq!(invoke(&main, "check_update", json!({})), Ok(Value::Null));
    assert_eq!(
        invoke(&main, "install_update", json!({})),
        Err(json!({ "code": "update_unavailable" }))
    );
}

#[test]
fn only_the_main_window_asks_for_updates() {
    let app = start(&data_dir("only_the_main_window_asks_for_updates"));
    let other = open(&app, "other");
    assert_denied_by_acl(invoke(&other, "check_update", json!({})));
    assert_denied_by_acl(invoke(&other, "install_update", json!({})));
    let main = main_window(&app);
    assert_denied_by_acl(invoke_from(
        "https://example.com",
        &main,
        "check_update",
        json!({}),
    ));
}

/// The plugin's own commands stay closed: the window goes through Rust.
#[test]
fn the_updater_plugin_is_not_reachable_from_the_window() {
    let app = start(&data_dir(
        "the_updater_plugin_is_not_reachable_from_the_window",
    ));
    let main = main_window(&app);
    for command in [
        "plugin:updater|check",
        "plugin:updater|download_and_install",
        "plugin:updater|install",
    ] {
        assert_denied_by_acl(invoke(&main, command, json!({})));
    }
}
