//! A running app with a simulated window, for the tests that call commands.

#![allow(dead_code)]

pub mod bridge;

use std::{
    fs,
    path::{Path, PathBuf},
};

use serde_json::Value;
use tauri::{
    App, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

pub const LOCAL_URL: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};

/// Empty data folder of one test, inside `target/`. Never the user's folder.
pub fn data_dir(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(test);
    let _ = fs::remove_dir_all(&dir);
    dir
}

pub struct TestApp(pub App<MockRuntime>);

impl TestApp {
    pub fn start(data_dir: &Path) -> Self {
        let app = readyomu_lib::builder(mock_builder())
            .build(tauri::generate_context!())
            .expect("app builds");
        readyomu_lib::start(app.handle(), data_dir).expect("app starts");
        Self(app)
    }

    pub fn main(&self) -> WebviewWindow<MockRuntime> {
        self.0
            .get_webview_window("main")
            .expect("main window is open")
    }

    pub fn open(&self, label: &str) -> WebviewWindow<MockRuntime> {
        WebviewWindowBuilder::new(&self.0, label, WebviewUrl::default())
            .build()
            .expect("window opens")
    }

    pub fn invoke(&self, cmd: &str, body: Value) -> Result<Value, Value> {
        self.invoke_from(LOCAL_URL, &self.main(), cmd, body)
    }

    pub fn invoke_from(
        &self,
        url: &str,
        window: &WebviewWindow<MockRuntime>,
        cmd: &str,
        body: Value,
    ) -> Result<Value, Value> {
        invoke_on(url, window, cmd, body)
    }
}

/// Without the app, which stays in its thread: a window goes to others.
pub fn invoke_on(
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

pub fn assert_denied_by_acl(result: Result<Value, Value>) {
    let error = result.expect_err("must be denied").to_string();
    assert!(error.contains("not allowed"), "not an ACL denial: {error}");
}
