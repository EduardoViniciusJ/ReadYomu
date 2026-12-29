//! The local channel of the MCP sidecar, on a running app: token, malformed
//! messages, limits, the open book and the sidecar's tool from end to end.

mod common;

use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

use common::{TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::{BookFormat, HighlightColor};
use readyomu_lib::store::{Database, NewBook, new_id};
use readyomu_mcp::app::{connect, exchange};
use readyomu_protocol::{
    Connection, FromApp, MAX_REQUEST_BYTES, MAX_RESPONSE_BYTES, PROTOCOL_VERSION, ToApp, Tool,
    address_is_safe, connection_file, decode, encode, read_line,
};
use serde_json::{Value, json};
use tauri::{Manager, async_runtime::block_on};
use tokio::io::{AsyncWriteExt, BufReader, duplex};

struct Setup {
    app: TestApp,
    dir: PathBuf,
}

fn setup(test: &str) -> Setup {
    let dir = data_dir(&format!("mcp-{test}"));
    Setup {
        app: TestApp::start(&dir),
        dir,
    }
}

/// The file the app wrote for the sidecar. The channel opens in the background.
fn connection(dir: &Path) -> Connection {
    let file = connection_file(dir);
    let start = Instant::now();
    while !file.exists() {
        assert!(
            start.elapsed() < Duration::from_secs(10),
            "no connection file"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    serde_json::from_slice(&fs::read(file).unwrap()).unwrap()
}

impl Setup {
    fn add_book(&self, title: &str) -> String {
        let database = self.app.0.state::<Database>();
        let store = database.store().unwrap();
        let id = new_id();
        let book = NewBook {
            id: id.clone(),
            file_hash: format!("hash of {title}"),
            format: BookFormat::Epub,
            title: title.into(),
            author: Some("Autora".into()),
            language: Some("pt-BR".into()),
            page_count: None,
            has_cover: false,
            needs_ocr: false,
        };
        store.library.add_book(&book).unwrap();
        id
    }

    fn open_book(&self, id: &str) {
        self.app
            .invoke("open_book", json!({ "bookId": id }))
            .unwrap();
    }

    fn close_book(&self, id: &str) -> Result<Value, Value> {
        self.app.invoke("close_book", json!({ "bookId": id }))
    }

    /// `get_current_book` through the sidecar's client, with the token of the file.
    fn current_book(&self) -> Result<Value, String> {
        let connection = connection(&self.dir);
        self.ask_with(&connection.token)
    }

    fn ask_with(&self, token: &str) -> Result<Value, String> {
        let connection = connection(&self.dir);
        block_on(async {
            let stream = connect(&connection.address).await.expect("channel is open");
            exchange(stream, token, Tool::GetCurrentBook).await
        })
    }

    /// Sends `bytes` as they are and returns every message until the app closes.
    fn raw(&self, bytes: Vec<u8>) -> Vec<FromApp> {
        self.raw_some(bytes, usize::MAX)
    }

    /// Like `raw`, but stops after `count` messages: a pipe cannot be half
    /// closed, so the app may still wait for more calls.
    fn raw_some(&self, bytes: Vec<u8>, count: usize) -> Vec<FromApp> {
        let connection = connection(&self.dir);
        block_on(async {
            let stream = connect(&connection.address).await.expect("channel is open");
            let (read, mut write) = tokio::io::split(stream);
            // The app may close before reading it all: a failed write is fine.
            let writing = tauri::async_runtime::spawn(async move {
                let _ = write.write_all(&bytes).await;
                write
            });
            let mut read = BufReader::new(read);
            let mut messages = Vec::new();
            let reading = async {
                while messages.len() < count {
                    let Ok(Some(line)) = read_line(&mut read, MAX_RESPONSE_BYTES).await else {
                        break;
                    };
                    messages.push(decode::<FromApp>(&line).expect("a message of the app"));
                }
            };
            tokio::time::timeout(Duration::from_secs(10), reading)
                .await
                .expect("the app closes the connection");
            drop(writing);
            messages
        })
    }
}

fn line(message: &ToApp) -> Vec<u8> {
    encode(message, MAX_REQUEST_BYTES).unwrap()
}

fn hello(token: &str) -> Vec<u8> {
    line(&ToApp::Hello {
        protocol: PROTOCOL_VERSION,
        token: token.into(),
    })
}

fn call() -> Vec<u8> {
    line(&ToApp::Call {
        id: 1,
        tool: Tool::GetCurrentBook,
    })
}

fn refused(code: &str) -> FromApp {
    FromApp::Refused { code: code.into() }
}

#[test]
fn get_current_book_answers_the_book_open_in_the_reader() {
    let setup = setup("current");
    let id = setup.add_book("O Farol");
    setup.open_book(&id);
    let book = setup.current_book().expect("the open book");
    // Title, author and language come from the book file: marked as content, cut short.
    let notice = book["bookContent"]["notice"].clone();
    assert!(notice.is_string(), "{book}");
    assert_eq!(
        book,
        json!({
            "id": id,
            "format": "epub",
            "pageCount": null,
            "progress": 0.0,
            // How many items `read_memory` would give: a reminder to call it.
            "memory": { "book": 0, "user": 0 },
            "bookContent": {
                "title": "O Farol",
                "author": "Autora",
                "language": "pt-BR",
                "notice": notice
            }
        })
    );
}

/// So "highlight the definitions" finds the color. Without names, the answer above.
#[test]
fn get_current_book_tells_the_names_of_the_colors() {
    let setup = setup("color-names");
    let id = setup.add_book("O Farol");
    setup.open_book(&id);
    let database = setup.app.0.state::<Database>();
    let library = &database.store().unwrap().library;
    for (color, name) in [
        (HighlightColor::Yellow, "Definição"),
        (HighlightColor::Orange, "Dúvida"),
    ] {
        library.set_color_name(color, Some(name)).unwrap();
    }
    let names = || setup.current_book().unwrap()["colorNames"].clone();
    let both = json!({ "yellow": "Definição", "orange": "Dúvida" });
    assert_eq!(names(), both);
    for color in [HighlightColor::Yellow, HighlightColor::Orange] {
        library.set_color_name(color, None).unwrap();
    }
    assert_eq!(names(), Value::Null);
}

#[test]
fn a_long_title_is_cut_short() {
    let setup = setup("current-long");
    let id = setup.add_book(&"T".repeat(300));
    setup.open_book(&id);
    let book = setup.current_book().unwrap();
    let title = book["bookContent"]["title"].as_str().unwrap_or_default();
    assert_eq!(title.chars().count(), 100, "{book}");
}

#[test]
fn no_book_is_open_before_opening_and_after_closing() {
    let setup = setup("none-open");
    assert_eq!(setup.current_book(), Err("no_book_open".into()));
    let id = setup.add_book("O Farol");
    setup.open_book(&id);
    assert!(setup.current_book().is_ok());
    setup.close_book(&id).unwrap();
    assert_eq!(setup.current_book(), Err("no_book_open".into()));
}

#[test]
fn closing_another_book_keeps_the_open_one() {
    let setup = setup("close-other");
    let first = setup.add_book("Primeiro");
    let second = setup.add_book("Segundo");
    setup.open_book(&first);
    setup.open_book(&second);
    setup.close_book(&first).unwrap();
    assert_eq!(
        setup.current_book().unwrap()["bookContent"]["title"],
        "Segundo"
    );
}

#[test]
fn a_removed_book_is_not_the_current_one() {
    let setup = setup("removed");
    let id = setup.add_book("O Farol");
    setup.open_book(&id);
    let body = json!({ "bookId": id, "keepNotes": true });
    setup.app.invoke("remove_book", body).unwrap();
    assert_eq!(setup.current_book(), Err("not_found".into()));
}

#[test]
fn a_wrong_token_is_refused() {
    let setup = setup("wrong-token");
    let token = connection(&setup.dir).token;
    let wrong = token.replace(&token[..1], if &token[..1] == "a" { "b" } else { "a" });
    assert_eq!(setup.ask_with(&wrong), Err("unauthorized".into()));
    assert_eq!(setup.ask_with(""), Err("unauthorized".into()));
    // The call after a refused hello gets no answer: the connection is over.
    let answers = setup.raw([hello(&wrong), call()].concat());
    assert_eq!(answers, [refused("unauthorized")]);
}

#[test]
fn a_call_without_hello_is_refused() {
    let setup = setup("no-hello");
    assert_eq!(setup.raw(call()), [refused("unauthorized")]);
}

#[test]
fn another_protocol_version_is_refused() {
    let setup = setup("version");
    let token = connection(&setup.dir).token;
    let hello = line(&ToApp::Hello {
        protocol: PROTOCOL_VERSION + 1,
        token,
    });
    assert_eq!(setup.raw(hello), [refused("unsupported_protocol")]);
}

#[test]
fn a_malformed_message_is_refused_and_the_connection_ends() {
    let setup = setup("malformed");
    let token = connection(&setup.dir).token;
    let answers = setup.raw([hello(&token), b"{broken\n".to_vec(), call()].concat());
    assert_eq!(answers, [FromApp::Welcome, refused("malformed_message")]);
    let second_hello = setup.raw([hello(&token), hello(&token)].concat());
    assert_eq!(
        second_hello,
        [FromApp::Welcome, refused("malformed_message")]
    );
}

#[test]
fn a_message_over_the_limit_is_refused() {
    let setup = setup("too-large");
    let token = connection(&setup.dir).token;
    let mut huge = vec![b'a'; MAX_REQUEST_BYTES + 1];
    huge.push(b'\n');
    assert_eq!(setup.raw(huge.clone()), [refused("message_too_large")]);
    let answers = setup.raw([hello(&token), huge].concat());
    assert_eq!(answers, [FromApp::Welcome, refused("message_too_large")]);
}

#[test]
fn several_calls_go_through_one_connection() {
    let setup = setup("several");
    let token = connection(&setup.dir).token;
    let answers = setup.raw_some([hello(&token), call(), call()].concat(), 3);
    let error = FromApp::Error {
        id: 1,
        code: "no_book_open".into(),
    };
    assert_eq!(answers, [FromApp::Welcome, error.clone(), error]);
}

#[test]
fn the_connection_file_has_a_long_random_token_and_a_local_address() {
    let setup = setup("file");
    let connection = connection(&setup.dir);
    assert_eq!(connection.protocol, PROTOCOL_VERSION);
    assert_eq!(connection.token.len(), 64);
    assert!(
        connection
            .token
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    );
    assert!(address_is_safe(&setup.dir, &connection.address));
}

#[cfg(unix)]
#[test]
fn only_the_user_can_read_the_connection_file() {
    use std::os::unix::fs::PermissionsExt;
    let setup = setup("permissions");
    let _ = connection(&setup.dir);
    let mode = |path: PathBuf| fs::metadata(path).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode(connection_file(&setup.dir)), 0o600);
    assert_eq!(mode(setup.dir.join("mcp")), 0o700);
}

#[test]
fn each_run_of_the_app_has_a_new_token_and_closing_removes_the_file() {
    let dir = data_dir("mcp-runs");
    let first = TestApp::start(&dir);
    let token = connection(&dir).token;
    readyomu_lib::stop(first.0.handle());
    assert!(!connection_file(&dir).exists(), "file left after closing");
    let second = TestApp::start(&dir);
    assert_ne!(connection(&dir).token, token);
    readyomu_lib::stop(second.0.handle());
}

#[test]
fn after_closing_the_channel_is_gone() {
    let setup = setup("closed");
    let address = connection(&setup.dir).address;
    readyomu_lib::stop(setup.app.0.handle());
    let opened = block_on(async {
        let stream = connect(&address).await?;
        // A socket may accept before the app's loop ends: the hello must fail.
        exchange(stream, "x", Tool::GetCurrentBook)
            .await
            .map_err(std::io::Error::other)
    });
    assert!(opened.is_err());
}

#[test]
fn close_book_is_only_for_the_main_window() {
    let setup = setup("acl");
    let other = setup.app.open("other");
    let body = json!({ "bookId": new_id() });
    let denied = setup
        .app
        .invoke_from(common::LOCAL_URL, &other, "close_book", body);
    assert_denied_by_acl(denied);
}

#[test]
fn closing_a_book_needs_a_valid_id() {
    let setup = setup("close-id");
    let refused = setup.close_book("../not-an-id");
    assert_eq!(refused, Err(json!({ "code": "invalid_book_id" })));
}

#[cfg(windows)]
#[test]
fn the_pipe_refuses_clients_from_the_network() {
    use tokio::net::windows::named_pipe::{ClientOptions, ServerOptions};
    let setup = setup("remote");
    let address = connection(&setup.dir).address;
    let name = address.trim_start_matches(r"\\.\pipe\");
    // The same pipe through the network path of this computer counts as remote.
    let remote = ClientOptions::new().open(format!(r"\\localhost\pipe\{name}"));
    assert!(remote.is_err(), "a network client reached the pipe");
    // Control: a pipe that accepts remote clients, to see if the path works here.
    let control = format!(r"readyomu-test-control-{}", std::process::id());
    let accepted = block_on(async {
        let server = ServerOptions::new()
            .reject_remote_clients(false)
            .create(format!(r"\\.\pipe\{control}"))
            .unwrap();
        let client = ClientOptions::new().open(format!(r"\\localhost\pipe\{control}"));
        drop(server);
        client.is_ok()
    });
    eprintln!("control pipe reached through \\\\localhost: {accepted}");
}

/// JSON-RPC over the sidecar's MCP server, run in this process.
struct Mcp {
    write: tokio::io::WriteHalf<tokio::io::DuplexStream>,
    read: BufReader<tokio::io::ReadHalf<tokio::io::DuplexStream>>,
}

impl Mcp {
    async fn start(dir: PathBuf) -> Self {
        let (client, server) = duplex(1 << 20);
        let (server_read, server_write) = tokio::io::split(server);
        tauri::async_runtime::spawn(readyomu_mcp::serve(dir, server_read, server_write));
        let (read, write) = tokio::io::split(client);
        let mut mcp = Self {
            write,
            read: BufReader::new(read),
        };
        let params = json!({
            "protocolVersion": "2025-06-18",
            "capabilities": {},
            "clientInfo": { "name": "test", "version": "1" }
        });
        mcp.request(1, "initialize", params).await;
        mcp.send(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))
            .await;
        mcp
    }

    async fn send(&mut self, message: Value) {
        let line = format!("{message}\n");
        self.write.write_all(line.as_bytes()).await.unwrap();
    }

    async fn request(&mut self, id: u64, method: &str, params: Value) -> Value {
        let request = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        self.send(request).await;
        loop {
            let line =
                tokio::time::timeout(Duration::from_secs(20), read_line(&mut self.read, 1 << 20))
                    .await
                    .expect("the sidecar answers")
                    .unwrap()
                    .expect("a line");
            let message: Value = serde_json::from_slice(&line).unwrap();
            if message["id"] == id {
                return message;
            }
        }
    }
}

#[test]
fn the_sidecar_tool_reads_the_open_book_from_the_app() {
    let setup = setup("end-to-end");
    let id = setup.add_book("O Farol");
    setup.open_book(&id);
    let _ = connection(&setup.dir);
    let result = block_on(async {
        let mut mcp = Mcp::start(setup.dir.clone()).await;
        let params = json!({ "name": "get_current_book", "arguments": {} });
        mcp.request(2, "tools/call", params).await["result"].clone()
    });
    assert_eq!(result["isError"], false, "{result}");
    let text = result["content"][0]["text"].as_str().unwrap();
    let book: Value = serde_json::from_str(text).unwrap();
    assert_eq!(book["id"], id);
    assert_eq!(book["bookContent"]["title"], "O Farol");
}

#[test]
fn the_sidecar_looks_in_the_data_folder_of_this_app() {
    assert_eq!(
        readyomu_mcp::args::APP_IDENTIFIER,
        readyomu_domain::APP_IDENTIFIER
    );
}
