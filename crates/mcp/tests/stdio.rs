//! The real readyomu-mcp program, spoken to over stdio as an AI CLI does, with
//! the app closed. The app side is tested in `backend/tests/mcp_bridge.rs`.

use std::{
    fs,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::mpsc::{self, Receiver},
    thread,
    time::Duration,
};

use readyomu_mcp::message;
use serde_json::{Value, json};

/// Empty data folder of one test, inside `target/`. Never the user's folder.
fn data_dir(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("mcp-{test}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

struct Sidecar {
    child: Child,
    stdin: ChildStdin,
    lines: Receiver<String>,
}

impl Sidecar {
    fn start(data_dir: &Path) -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_readyomu-mcp"))
            .arg("--data-dir")
            .arg(data_dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .expect("sidecar starts");
        let stdin = child.stdin.take().unwrap();
        let stdout = BufReader::new(child.stdout.take().unwrap());
        let (send, lines) = mpsc::channel();
        thread::spawn(move || {
            for line in stdout.lines().map_while(Result::ok) {
                let _ = send.send(line);
            }
        });
        let mut sidecar = Self {
            child,
            stdin,
            lines,
        };
        let init = sidecar.request(1, "initialize", initialize_params());
        assert!(init["result"]["serverInfo"]["name"] == "readyomu", "{init}");
        sidecar.notify("notifications/initialized");
        sidecar
    }

    fn send(&mut self, message: Value) {
        writeln!(self.stdin, "{message}").unwrap();
        self.stdin.flush().unwrap();
    }

    fn notify(&mut self, method: &str) {
        self.send(json!({ "jsonrpc": "2.0", "method": method }));
    }

    /// The answer to the request, skipping notifications.
    fn request(&mut self, id: u64, method: &str, params: Value) -> Value {
        let request = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        self.send(request);
        loop {
            let line = self
                .lines
                .recv_timeout(Duration::from_secs(20))
                .expect("the sidecar answers");
            let message: Value = serde_json::from_str(&line).unwrap();
            if message["id"] == id {
                return message;
            }
        }
    }

    fn call_tool(&mut self, id: u64, name: &str) -> Value {
        let params = json!({ "name": name, "arguments": {} });
        self.request(id, "tools/call", params)["result"].clone()
    }
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn initialize_params() -> Value {
    json!({
        "protocolVersion": "2025-06-18",
        "capabilities": {},
        "clientInfo": { "name": "test", "version": "1" }
    })
}

fn text(result: &Value) -> &str {
    result["content"][0]["text"].as_str().unwrap_or_default()
}

#[test]
fn the_tools_are_listed_even_with_the_app_closed() {
    let mut sidecar = Sidecar::start(&data_dir("list"));
    let list = sidecar.request(2, "tools/list", json!({}));
    let names: Vec<&str> = list["result"]["tools"]
        .as_array()
        .expect("a list of tools")
        .iter()
        .filter_map(|tool| tool["name"].as_str())
        .collect();
    assert_eq!(names, ["get_current_book"]);
}

#[test]
fn with_the_app_closed_a_call_says_to_open_it() {
    let mut sidecar = Sidecar::start(&data_dir("closed"));
    let result = sidecar.call_tool(2, "get_current_book");
    assert_eq!(result["isError"], true, "{result}");
    assert_eq!(
        text(&result),
        "ReadYomu is not open. Open ReadYomu and try again. (app_not_running)"
    );
}

#[test]
fn a_connection_file_left_by_a_closed_app_still_says_to_open_it() {
    let dir = data_dir("stale");
    fs::create_dir_all(dir.join("mcp")).unwrap();
    let address = if cfg!(windows) {
        r"\\.\pipe\readyomu-00000000000000000000000000000000".to_string()
    } else {
        dir.join("mcp").join("readyomu.sock").display().to_string()
    };
    let file = json!({ "protocol": 1, "address": address, "token": "ab" });
    fs::write(dir.join("mcp").join("connection.json"), file.to_string()).unwrap();
    let mut sidecar = Sidecar::start(&dir);
    let result = sidecar.call_tool(2, "get_current_book");
    assert_eq!(result["isError"], true, "{result}");
    assert!(text(&result).ends_with("(app_not_running)"), "{result}");
}

#[test]
fn a_connection_file_pointing_elsewhere_is_not_trusted() {
    let dir = data_dir("elsewhere");
    fs::create_dir_all(dir.join("mcp")).unwrap();
    let address = if cfg!(windows) {
        r"\\server\pipe\readyomu-00000000000000000000000000000000"
    } else {
        "/tmp/other.sock"
    };
    let file = json!({ "protocol": 1, "address": address, "token": "ab" });
    fs::write(dir.join("mcp").join("connection.json"), file.to_string()).unwrap();
    let mut sidecar = Sidecar::start(&dir);
    let result = sidecar.call_tool(2, "get_current_book");
    assert!(text(&result).ends_with("(invalid_connection)"), "{result}");
}

#[test]
fn an_unknown_tool_is_an_error() {
    let mut sidecar = Sidecar::start(&data_dir("unknown"));
    let params = json!({ "name": "delete_book", "arguments": {} });
    let answer = sidecar.request(2, "tools/call", params);
    let refused = answer.get("error").is_some() || answer["result"]["isError"] == true;
    assert!(refused, "{answer}");
}

#[test]
fn messages_are_clear_and_end_with_the_code() {
    assert_eq!(
        message("no_book_open"),
        "No book is open in ReadYomu. Open a book and try again. (no_book_open)"
    );
    assert_eq!(
        message("unauthorized"),
        "ReadYomu could not answer. (unauthorized)"
    );
}
