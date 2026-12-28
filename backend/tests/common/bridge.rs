//! Calls the tools as a sidecar does: raw messages on the channel of a running app.

#![allow(dead_code)]

use std::{
    fs,
    path::Path,
    thread,
    time::{Duration, Instant},
};

use readyomu_mcp::app::connect;
use readyomu_protocol::{
    Connection, FromApp, MAX_RESPONSE_BYTES, connection_file, decode, read_line,
};
use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tokio::io::{AsyncWriteExt, BufReader};

/// Waits for the app to open its channel.
pub fn connection(data_dir: &Path) -> Connection {
    let file = connection_file(data_dir);
    let start = Instant::now();
    while !file.exists() {
        let waited = start.elapsed();
        assert!(waited < Duration::from_secs(10), "no connection file");
        thread::sleep(Duration::from_millis(20));
    }
    serde_json::from_slice(&fs::read(file).unwrap()).unwrap()
}

/// One tool call; the error is its stable code.
pub fn call(connection: &Connection, name: &str, args: Value) -> Result<Value, String> {
    let hello = json!({ "hello": { "protocol": connection.protocol, "token": connection.token } });
    let call = json!({ "call": { "id": 1, "tool": { "name": name, "args": args } } });
    block_on(async {
        let mut stream = connect(&connection.address).await.expect("channel is open");
        let lines = format!("{hello}\n{call}\n");
        stream.write_all(lines.as_bytes()).await.unwrap();
        let mut read = BufReader::new(stream);
        let mut answers = Vec::new();
        for _ in 0..2 {
            let line = read_line(&mut read, MAX_RESPONSE_BYTES).await.unwrap();
            answers.push(decode::<FromApp>(&line.expect("an answer")).unwrap());
        }
        assert_eq!(answers[0], FromApp::Welcome);
        match answers.remove(1) {
            FromApp::Result { value, .. } => Ok(value),
            FromApp::Error { code, .. } | FromApp::Refused { code } => Err(code),
            FromApp::Welcome => panic!("a second welcome"),
        }
    })
}
