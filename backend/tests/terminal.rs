//! The embedded terminal: a real shell in a pseudo terminal, from open to close,
//! and the commands the window calls. Every shell runs in a folder inside `target/`.

use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};

use readyomu_domain::{BookFormat, TerminalSize};
use readyomu_lib::pty::{TerminalError, TerminalSink, Terminals};
use readyomu_lib::store::{Added, Database, NewBook, Store, new_id};
use serde_json::{Value, json};
use tauri::{
    App, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

const LOCAL_URL: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};
/// A shell may take a while to start on a busy machine.
const PATIENCE: Duration = Duration::from_secs(30);

fn folder(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("terminal-{test}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn size(cols: u32, rows: u32) -> TerminalSize {
    TerminalSize::new(cols, rows).unwrap()
}

/// What the shell printed and how it ended, as the window would see it.
#[derive(Clone, Default)]
struct Screen {
    output: Arc<Mutex<Vec<u8>>>,
    exit: Arc<Mutex<Option<Option<u32>>>>,
}

impl TerminalSink for Screen {
    fn output(&self, bytes: &[u8]) {
        self.output.lock().unwrap().extend_from_slice(bytes);
    }

    fn exit(&self, code: Option<u32>) {
        *self.exit.lock().unwrap() = Some(code);
    }
}

impl Screen {
    fn text(&self) -> String {
        String::from_utf8_lossy(&self.output.lock().unwrap()).into_owned()
    }

    /// Waits until the output has `found`, and returns that match.
    fn wait_for<T>(&self, what: &str, found: impl Fn(&str) -> Option<T>) -> T {
        let start = Instant::now();
        loop {
            if let Some(value) = found(&self.text()) {
                return value;
            }
            assert!(start.elapsed() < PATIENCE, "no {what} in: {}", self.text());
            thread::sleep(Duration::from_millis(50));
        }
    }

    fn wait_text(&self, text: &str) {
        self.wait_for(text, |output| output.contains(text).then_some(()));
    }

    fn ended(&self) -> bool {
        self.exit.lock().unwrap().is_some()
    }
}

/// Number after `name=` in the output, never the one in the typed line.
fn number_after(output: &str, name: &str) -> Option<u32> {
    let pattern = format!("{name}=");
    output.match_indices(&pattern).find_map(|(at, _)| {
        let digits: String = output[at + pattern.len()..]
            .chars()
            .take_while(char::is_ascii_digit)
            .collect();
        digits.parse().ok()
    })
}

fn alive(pid: u32) -> bool {
    if cfg!(windows) {
        let filter = format!("PID eq {pid}");
        let listed = Command::new("tasklist")
            .args(["/FI", &filter, "/NH", "/FO", "CSV"])
            .output()
            .unwrap();
        String::from_utf8_lossy(&listed.stdout).contains(&format!("\"{pid}\""))
    } else {
        let probe = Command::new("kill").args(["-0", &pid.to_string()]).output();
        probe.unwrap().status.success()
    }
}

fn wait_gone(pid: u32, what: &str) {
    let start = Instant::now();
    while alive(pid) {
        assert!(
            start.elapsed() < PATIENCE,
            "{what} ({pid}) is still running"
        );
        thread::sleep(Duration::from_millis(100));
    }
}

/// Opens a terminal and answers what a terminal answers at the start: on
/// Windows, the console asks where the cursor is and waits for the reply,
/// which the window gives in the app.
fn open(terminals: &Terminals, dir: &Path, size: TerminalSize, screen: &Screen) -> u64 {
    let id = terminals
        .open(dir, size, screen.clone())
        .expect("shell opens");
    if cfg!(windows) {
        screen.wait_text("\x1b[6n");
        terminals.write(id, b"\x1b[1;1R").unwrap();
    }
    id
}

/// The line the user would type, with Enter.
fn typed(line: &str) -> Vec<u8> {
    format!("{line}\r").into_bytes()
}

#[cfg(windows)]
mod lines {
    pub const MARK_AND_FOLDER: &str =
        r#"Write-Output ("mark" + "ed"); Write-Output ("dir=" + (Get-Location).Path)"#;
    pub const SIZE: &str = r#"Write-Output ("size=" + $Host.UI.RawUI.WindowSize.Height + "x" + $Host.UI.RawUI.WindowSize.Width)"#;
    /// A program inside the shell, as a command-line AI would be: attached to
    /// the same console and in front, with the shell waiting for it.
    pub const PROGRAM: &str = r#"$p = Start-Process ping -ArgumentList '-n','600','127.0.0.1' -NoNewWindow -PassThru; Write-Output ("program=" + $p.Id); $p.WaitForExit()"#;
}

#[cfg(unix)]
mod lines {
    pub const MARK_AND_FOLDER: &str = r#"echo "mark""ed"; echo "dir=$(pwd)""#;
    pub const SIZE: &str = r#"echo "size=$(stty size | tr ' ' x)""#;
    pub const PROGRAM: &str = r#"sh -c 'echo "program=$$"; exec sleep 600'"#;
}

#[test]
fn the_shell_starts_in_the_folder_and_answers_what_is_typed() {
    let dir = folder("answers");
    let terminals = Terminals::default();
    let screen = Screen::default();
    let id = open(&terminals, &dir, size(200, 30), &screen);
    terminals.write(id, &typed(lines::MARK_AND_FOLDER)).unwrap();
    screen.wait_text("marked");
    let name = dir.file_name().unwrap().to_str().unwrap();
    screen.wait_for("folder", |output| {
        output
            .match_indices("dir=")
            .any(|(at, _)| output[at..].lines().next().unwrap().contains(name))
            .then_some(())
    });
    terminals.close(id).unwrap();
}

/// The path of the session folder is long and says nothing to the reader.
#[test]
fn the_prompt_is_short_and_hides_the_folder() {
    let dir = folder("prompt");
    let terminals = Terminals::default();
    let screen = Screen::default();
    let id = open(&terminals, &dir, size(200, 30), &screen);
    screen.wait_text("ReadYomu \u{203a} ");
    let name = dir.file_name().unwrap().to_str().unwrap();
    assert!(!screen.text().contains(name), "{}", screen.text());
    terminals.close(id).unwrap();
}

/// A profile the policy of Windows blocks would print an error in red.
#[cfg(windows)]
#[test]
fn the_shell_starts_without_the_profile_of_the_user() {
    let dir = folder("profile");
    let terminals = Terminals::default();
    let screen = Screen::default();
    let id = open(&terminals, &dir, size(200, 30), &screen);
    let line = r#"Write-Output ("args=" + ([Environment]::GetCommandLineArgs() -contains '-NoProfile') + ";")"#;
    terminals.write(id, &typed(line)).unwrap();
    let given = screen.wait_for("arguments", |output| {
        ["args=True;", "args=False;"]
            .into_iter()
            .find(|answer| output.contains(answer))
    });
    assert_eq!(given, "args=True;");
    terminals.close(id).unwrap();
}

#[test]
fn resizing_reaches_the_shell() {
    let dir = folder("resize");
    let terminals = Terminals::default();
    let screen = Screen::default();
    let id = open(&terminals, &dir, size(80, 24), &screen);
    terminals.resize(id, size(132, 40)).unwrap();
    terminals.write(id, &typed(lines::SIZE)).unwrap();
    screen.wait_text("size=40x132");
    terminals.close(id).unwrap();
}

#[test]
fn closing_ends_the_shell_and_the_program_inside_it() {
    let dir = folder("close");
    let terminals = Terminals::default();
    let screen = Screen::default();
    let id = open(&terminals, &dir, size(200, 30), &screen);
    let shell = terminals.shell_pid(id).expect("the shell has a process");
    terminals.write(id, &typed(lines::PROGRAM)).unwrap();
    let program = screen.wait_for("program id", |output| number_after(output, "program"));
    assert!(alive(shell) && alive(program));

    terminals.close(id).unwrap();
    wait_gone(shell, "shell");
    wait_gone(program, "program inside the shell");
    let start = Instant::now();
    while !screen.ended() {
        assert!(start.elapsed() < PATIENCE, "the window never heard the end");
        thread::sleep(Duration::from_millis(50));
    }
    assert_eq!(terminals.write(id, b"x"), Err(TerminalError::NotFound));
}

#[test]
fn dropping_the_terminals_ends_the_shell() {
    let dir = folder("drop");
    let terminals = Terminals::default();
    let id = terminals
        .open(&dir, size(80, 24), Screen::default())
        .unwrap();
    let shell = terminals.shell_pid(id).unwrap();
    drop(terminals);
    wait_gone(shell, "shell");
}

#[test]
fn quitting_the_app_ends_the_shell_before_it_returns() {
    let dir = folder("quit");
    let terminals = Terminals::default();
    let screen = Screen::default();
    let id = open(&terminals, &dir, size(80, 24), &screen);
    let shell = terminals.shell_pid(id).unwrap();
    terminals.close_all();
    assert!(!alive(shell), "the app may end right after this call");
    assert_eq!(terminals.write(id, b"x"), Err(TerminalError::NotFound));
}

/// The most chats a book may have open at once.
const LIMIT: usize = 6;

fn open_quietly(terminals: &Terminals, dir: &Path) -> Result<u64, TerminalError> {
    terminals.open(dir, size(80, 24), Screen::default())
}

#[test]
fn a_book_has_several_terminals_and_each_is_on_its_own() {
    let dir = folder("several");
    let terminals = Terminals::default();
    let (one, two) = (Screen::default(), Screen::default());
    let first = open(&terminals, &dir, size(200, 30), &one);
    let second = open(&terminals, &dir, size(200, 30), &two);
    assert_ne!(first, second);
    let first_shell = terminals.shell_pid(first).expect("the first shell goes on");
    terminals
        .write(first, &typed(lines::MARK_AND_FOLDER))
        .unwrap();
    one.wait_text("marked");
    assert!(!two.text().contains("marked"), "{}", two.text());

    terminals.close(first).unwrap();
    wait_gone(first_shell, "first shell");
    assert_eq!(terminals.write(first, b"x"), Err(TerminalError::NotFound));
    terminals
        .write(second, &typed(lines::MARK_AND_FOLDER))
        .unwrap();
    two.wait_text("marked");
    terminals.close(second).unwrap();
}

#[test]
fn a_book_has_a_limit_of_terminals_and_closing_one_gives_its_place() {
    let dir = folder("limit");
    let terminals = Terminals::default();
    let ids: Vec<u64> = (0..LIMIT)
        .map(|_| open_quietly(&terminals, &dir).expect("shell opens"))
        .collect();
    let refused = open_quietly(&terminals, &dir).map_err(TerminalError::code);
    assert_eq!(refused, Err("terminal_limit"));
    let open = ids.iter().filter_map(|id| terminals.shell_pid(*id));
    assert_eq!(open.count(), LIMIT, "the refused one closed none");

    terminals.close(ids[0]).unwrap();
    assert!(open_quietly(&terminals, &dir).is_ok());
}

/// The reader shows one book at a time: nothing of the last one stays behind.
#[test]
fn a_terminal_of_another_book_closes_those_of_the_last_one() {
    let (last, next) = (folder("last-book"), folder("next-book"));
    let terminals = Terminals::default();
    let old = [&last, &last].map(|dir| {
        let id = open_quietly(&terminals, dir).unwrap();
        (id, terminals.shell_pid(id))
    });
    let new = open_quietly(&terminals, &next).unwrap();
    for (id, shell) in old {
        wait_gone(shell.expect("both were open"), "shell of the last book");
        assert_eq!(terminals.write(id, b"x"), Err(TerminalError::NotFound));
    }
    assert!(terminals.shell_pid(new).is_some_and(alive));
}

#[test]
fn quitting_the_app_ends_every_shell() {
    let dir = folder("quit-all");
    let terminals = Terminals::default();
    let shells = [(); 3].map(|()| {
        let id = open(&terminals, &dir, size(80, 24), &Screen::default());
        terminals.shell_pid(id).expect("the shell has a process")
    });
    assert!(shells.into_iter().all(alive), "all open at once");
    terminals.close_all();
    assert!(!shells.into_iter().any(alive), "all gone before it returns");
}

#[test]
fn a_window_that_loads_again_leaves_no_shell_behind() {
    let dir = folder("reload");
    let terminals = Terminals::default();
    let shells = [(); 2].map(|()| {
        let id = open_quietly(&terminals, &dir).unwrap();
        terminals.shell_pid(id).unwrap()
    });
    terminals.forget_all();
    for shell in shells {
        wait_gone(shell, "shell of the page before");
    }
    assert!(open_quietly(&terminals, &dir).is_ok());
}

#[test]
fn a_shell_that_exits_tells_the_window() {
    let dir = folder("exit");
    let terminals = Terminals::default();
    let screen = Screen::default();
    let id = open(&terminals, &dir, size(80, 24), &screen);
    terminals.write(id, &typed("exit 3")).unwrap();
    let start = Instant::now();
    while !screen.ended() {
        assert!(start.elapsed() < PATIENCE, "no exit: {}", screen.text());
        thread::sleep(Duration::from_millis(50));
    }
    assert_eq!(*screen.exit.lock().unwrap(), Some(Some(3)));
    terminals.close(id).unwrap();
}

#[test]
fn unknown_terminals_are_refused() {
    let terminals = Terminals::default();
    assert_eq!(terminals.write(7, b"x"), Err(TerminalError::NotFound));
    assert_eq!(
        terminals.resize(7, size(80, 24)),
        Err(TerminalError::NotFound)
    );
    assert_eq!(terminals.close(7), Err(TerminalError::NotFound));
    assert_eq!(terminals.shell_pid(7), None);
}

// The commands, called the way the window calls them.

struct Setup {
    app: App<MockRuntime>,
    main: WebviewWindow<MockRuntime>,
    dir: PathBuf,
}

fn setup(test: &str) -> Setup {
    setup_with(test, |_| {})
}

/// `before` prepares the data folder before the app starts.
fn setup_with(test: &str, before: impl FnOnce(&Path)) -> Setup {
    let dir = folder(&format!("app-{test}"));
    before(&dir);
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    readyomu_lib::start(app.handle(), &dir).expect("app starts");
    let main = app.get_webview_window("main").expect("main window is open");
    Setup { app, main, dir }
}

fn call(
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
    get_ipc_response(window, request).map(|body| body.deserialize().unwrap())
}

impl Setup {
    fn store(&self) -> &Store {
        self.app.state::<Database>().inner().store().unwrap()
    }

    fn add_book(&self) -> String {
        let book = NewBook {
            id: new_id(),
            file_hash: "hash".into(),
            format: BookFormat::Txt,
            title: "Livro".into(),
            author: None,
            language: None,
            page_count: None,
            has_cover: false,
            needs_ocr: false,
        };
        assert_eq!(self.store().library.add_book(&book).unwrap(), Added::New);
        book.id
    }

    fn call(&self, cmd: &str, body: Value) -> Result<Value, Value> {
        call(LOCAL_URL, &self.main, cmd, body)
    }

    fn open(&self, book_id: &str, cols: u32, rows: u32) -> Result<Value, Value> {
        let body = json!({
            "bookId": book_id, "cols": cols, "rows": rows,
            "output": "__CHANNEL__:1", "exit": "__CHANNEL__:2",
        });
        self.call("terminal_open", body)
    }
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

fn commands(id: u64, book_id: &str) -> Vec<(&'static str, Value)> {
    vec![
        (
            "terminal_open",
            json!({ "bookId": book_id, "cols": 80, "rows": 24,
                    "output": "__CHANNEL__:1", "exit": "__CHANNEL__:2" }),
        ),
        ("terminal_write", json!({ "id": id, "data": "x" })),
        (
            "terminal_resize",
            json!({ "id": id, "cols": 80, "rows": 24 }),
        ),
        ("terminal_close", json!({ "id": id })),
        ("dismiss_terminal_notice", json!({})),
    ]
}

#[test]
fn only_the_local_main_window_may_use_the_terminal() {
    let setup = setup("acl");
    let book = setup.add_book();
    let other = WebviewWindowBuilder::new(&setup.app, "other", WebviewUrl::default())
        .build()
        .expect("window opens");
    for (cmd, body) in commands(1, &book) {
        for (url, window) in [(LOCAL_URL, &other), ("https://example.com", &setup.main)] {
            let error = call(url, window, cmd, body.clone()).expect_err(cmd);
            let error = error.to_string();
            assert!(error.contains("not allowed"), "{cmd}: {error}");
            assert!(!error.contains("Command not found"), "{cmd}: {error}");
        }
    }
}

#[test]
fn the_terminal_opens_in_the_session_folder_of_the_book() {
    let setup = setup("open");
    let book = setup.add_book();
    let id = setup.open(&book, 80, 24).expect("terminal opens");
    assert!(setup.dir.join("sessions").join(&book).is_dir());
    assert_eq!(
        setup.call("terminal_write", json!({ "id": id, "data": "echo\r" })),
        Ok(Value::Null)
    );
    assert_eq!(
        setup.call(
            "terminal_resize",
            json!({ "id": id, "cols": 100, "rows": 30 })
        ),
        Ok(Value::Null)
    );
    assert_eq!(
        setup.call("terminal_close", json!({ "id": id })),
        Ok(Value::Null)
    );
    assert_eq!(
        setup.call("terminal_close", json!({ "id": id })),
        code("terminal_not_found")
    );
}

#[test]
fn only_a_book_in_the_library_gets_a_terminal() {
    let setup = setup("books");
    for (book, expected) in [
        ("", "invalid_book_id"),
        ("../../../readyomu.db", "invalid_book_id"),
        (new_id().as_str(), "not_found"),
    ] {
        assert_eq!(setup.open(book, 80, 24), code(expected), "{book:?}");
    }
    assert!(!setup.dir.join("sessions").exists(), "no folder for them");
}

#[test]
fn sizes_and_writes_out_of_the_limits_are_refused() {
    let setup = setup("limits");
    let book = setup.add_book();
    for (cols, rows) in [(0, 24), (501, 24), (80, 0), (80, 201)] {
        assert_eq!(
            setup.open(&book, cols, rows),
            code("invalid_value"),
            "{cols}x{rows}"
        );
    }
    let id = setup.open(&book, 80, 24).unwrap();
    let big = "a".repeat(readyomu_domain::MAX_TERMINAL_INPUT + 1);
    for data in ["", big.as_str()] {
        let body = json!({ "id": id, "data": data });
        assert_eq!(setup.call("terminal_write", body), code("invalid_value"));
    }
    let body = json!({ "id": id, "cols": 80, "rows": 999 });
    assert_eq!(setup.call("terminal_resize", body), code("invalid_value"));
    setup.call("terminal_close", json!({ "id": id })).unwrap();
}

#[test]
fn the_window_is_told_when_the_book_has_too_many_terminals() {
    let setup = setup("too-many");
    let book = setup.add_book();
    for _ in 0..LIMIT {
        setup.open(&book, 80, 24).expect("terminal opens");
    }
    assert_eq!(setup.open(&book, 80, 24), code("terminal_limit"));
}

#[test]
fn unknown_terminals_are_refused_by_the_commands() {
    let setup = setup("unknown");
    for (cmd, body) in [
        ("terminal_write", json!({ "id": 9, "data": "x" })),
        (
            "terminal_resize",
            json!({ "id": 9, "cols": 80, "rows": 24 }),
        ),
        ("terminal_close", json!({ "id": 9 })),
    ] {
        assert_eq!(setup.call(cmd, body), code("terminal_not_found"), "{cmd}");
    }
}

#[test]
fn the_notice_is_dismissed_for_good() {
    let setup = setup("notice");
    let before = setup.call("get_state", json!({})).unwrap();
    assert_eq!(before["terminalNoticeSeen"], false);
    let after = setup.call("dismiss_terminal_notice", json!({})).unwrap();
    assert_eq!(after["terminalNoticeSeen"], true);
    let saved = fs::read_to_string(setup.dir.join("preferences.json")).unwrap();
    let saved: Value = serde_json::from_str(&saved).unwrap();
    assert_eq!(saved["terminal_notice_seen"], true);
}

#[test]
fn a_dismissed_notice_stays_dismissed_after_a_restart() {
    let setup = setup_with("notice-restart", |dir| {
        let saved = json!({ "terminal_notice_seen": true });
        fs::write(dir.join("preferences.json"), saved.to_string()).unwrap();
    });
    let state = setup.call("get_state", json!({})).unwrap();
    assert_eq!(state["terminalNoticeSeen"], true);
}
