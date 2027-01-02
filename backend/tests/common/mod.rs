//! A running app with a simulated window, for the tests that call commands.

#![allow(dead_code)]

pub mod bridge;
pub mod dictionaries;
pub mod http_server;
pub mod ocr;
pub mod talk_setup;
pub mod translators;

use std::{
    fs,
    path::{Path, PathBuf},
};

use readyomu_lib::translation::Translation;
use serde_json::Value;
use tauri::{
    App, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    http::HeaderName,
    ipc::{CallbackFn, InvokeBody, InvokeResponseBody},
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

    /// For a command that answers with bytes.
    pub fn invoke_bytes(&self, cmd: &str, body: Value) -> Result<Vec<u8>, Value> {
        let answer = send(LOCAL_URL, &self.main(), cmd, &[], InvokeBody::Json(body))?;
        let InvokeResponseBody::Raw(bytes) = answer else {
            panic!("{cmd} did not answer with bytes");
        };
        Ok(bytes)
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

/// An app that starts with this translation in the place of the real one.
pub fn app_with(data_dir: &Path, translation: Translation) -> TestApp {
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    app.manage(translation);
    readyomu_lib::start(app.handle(), data_dir).expect("app starts");
    TestApp(app)
}

/// Without the app, which stays in its thread: a window goes to others.
pub fn invoke_on(
    url: &str,
    window: &WebviewWindow<MockRuntime>,
    cmd: &str,
    body: Value,
) -> Result<Value, Value> {
    let answer = send(url, window, cmd, &[], InvokeBody::Json(body))?;
    Ok(answer.deserialize().unwrap())
}

/// With bytes for a body, and what goes with them in headers.
pub fn invoke_raw(
    url: &str,
    window: &WebviewWindow<MockRuntime>,
    cmd: &str,
    headers: &[(&'static str, &str)],
    bytes: Vec<u8>,
) -> Result<InvokeResponseBody, Value> {
    send(url, window, cmd, headers, InvokeBody::Raw(bytes))
}

/// The way bytes come when the window cannot send them raw: a text, in base64.
pub fn invoke_text(
    window: &WebviewWindow<MockRuntime>,
    cmd: &str,
    headers: &[(&'static str, &str)],
    text: String,
) -> Result<InvokeResponseBody, Value> {
    send(
        LOCAL_URL,
        window,
        cmd,
        headers,
        InvokeBody::Json(text.into()),
    )
}

pub fn base64(bytes: &[u8]) -> String {
    const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let group = |three: &[u8]| {
        let byte = |at: usize| u32::from(three.get(at).copied().unwrap_or(0));
        let bits = byte(0) << 16 | byte(1) << 8 | byte(2);
        let letter = |at: usize| match at <= three.len() {
            true => char::from(LETTERS[(bits >> (18 - 6 * at) & 63) as usize]),
            false => '=',
        };
        [letter(0), letter(1), letter(2), letter(3)]
    };
    bytes.chunks(3).flat_map(group).collect()
}

fn send(
    url: &str,
    window: &WebviewWindow<MockRuntime>,
    cmd: &str,
    headers: &[(&'static str, &str)],
    body: InvokeBody,
) -> Result<InvokeResponseBody, Value> {
    let headers = headers
        .iter()
        .map(|(name, value)| (HeaderName::from_static(name), value.parse().unwrap()));
    let request = InvokeRequest {
        cmd: cmd.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: url.parse().unwrap(),
        body,
        headers: headers.collect(),
        invoke_key: tauri::test::INVOKE_KEY.to_string(),
    };
    get_ipc_response(window, request)
}

pub fn assert_denied_by_acl(result: Result<Value, Value>) {
    let error = result.expect_err("must be denied").to_string();
    assert!(error.contains("not allowed"), "not an ACL denial: {error}");
}
