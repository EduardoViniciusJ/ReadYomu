//! The saved chat tabs: each one goes back to its own conversation. With fake
//! programs; never the user's real programs, conversations or data folder.

mod common;

use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir, invoke_on};
use readyomu_domain::{AiAgent, BookFormat, Conversation, UiLanguage};
use readyomu_lib::agents::{
    self, ClaudeHome, Codex, GoOn, McpSidecar, codex_conversation, new_conversation,
};
use readyomu_lib::pty::{ask_shell, environment};
use readyomu_lib::store::{
    Added, AiChat, Annotations, Database, MAX_AI_CHATS, NewBook, Store, StoreError, migrations,
    new_id,
};
use rusqlite::Connection;
use serde_json::{Value, json};
use tauri::Manager;

const THREAD: &str = "01a2aa98-bce4-7b53-9153-03075cea5469";
const PATIENCE: Duration = Duration::from_secs(20);

fn folder(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("ai chats {test}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn add_book(store: &Store, hash: &str) -> String {
    let book = NewBook {
        id: new_id(),
        file_hash: hash.into(),
        format: BookFormat::Txt,
        title: "Livro".into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    assert_eq!(store.library.add_book(&book).unwrap(), Added::New);
    book.id
}

fn talk(agent: AiAgent) -> Conversation {
    let id = match agent {
        AiAgent::Opencode => format!("ses_{}", new_id().replace('-', "")),
        _ => new_id(),
    };
    Conversation::new(agent, &id).unwrap()
}

fn names(chats: &[AiChat]) -> Vec<(AiAgent, u32)> {
    chats.iter().map(|chat| (chat.agent, chat.number)).collect()
}

fn code<T: std::fmt::Debug>(result: Result<T, StoreError>) -> &'static str {
    result.expect_err("must fail").code()
}

// --- The database --------------------------------------------------------

#[test]
fn tabs_come_back_after_reopening_in_the_order_they_were_opened() {
    let dir = data_dir("ai-chats-reopen");
    let store = Store::open(&dir).unwrap();
    let book = add_book(&store, "h1");
    let other = add_book(&store, "h2");
    let agents = [AiAgent::Codex, AiAgent::Claude, AiAgent::Opencode];
    let talks = agents.map(talk);
    for talk in &talks {
        store.library.add_ai_chat(&book, talk).unwrap();
    }
    drop(store);

    let store = Store::open(&dir).unwrap();
    let chats = store.library.ai_chats(&book).unwrap();
    assert_eq!(names(&chats), agents.map(|agent| (agent, 1)));
    let kept: Vec<_> = chats.iter().map(|chat| chat.conversation.clone()).collect();
    assert_eq!(kept, talks);
    for chat in &chats {
        assert_eq!(&store.library.ai_chat(&book, &chat.id).unwrap(), chat);
        assert_eq!(code(store.library.ai_chat(&other, &chat.id)), "not_found");
    }
    assert_eq!(store.library.ai_chats(&other).unwrap(), []);
}

#[test]
fn a_new_tab_takes_the_smallest_free_number_of_its_program() {
    let store = Store::open(&data_dir("ai-chats-number")).unwrap();
    let book = add_book(&store, "h1");
    let add = |agent| store.library.add_ai_chat(&book, &talk(agent)).unwrap();
    let first = add(AiAgent::Claude);
    assert_eq!(first.number, 1);
    assert_eq!(add(AiAgent::Claude).number, 2);
    assert_eq!(add(AiAgent::Codex).number, 1);
    store.library.forget_ai_chat(&book, &first.id).unwrap();
    assert_eq!(add(AiAgent::Claude).number, 1);
    assert_eq!(add(AiAgent::Claude).number, 3);
}

#[test]
fn a_book_keeps_up_to_six_tabs() {
    let store = Store::open(&data_dir("ai-chats-limit")).unwrap();
    let book = add_book(&store, "h1");
    let other = add_book(&store, "h2");
    let add = |book: &str| store.library.add_ai_chat(book, &talk(AiAgent::Claude));
    let chats: Vec<_> = (0..MAX_AI_CHATS).map(|_| add(&book).unwrap()).collect();
    assert_eq!(code(add(&book)), "ai_chat_limit");
    assert_eq!(store.library.ai_chats(&book).unwrap(), chats);
    add(&other).expect("another book has its own");
    store.library.forget_ai_chat(&book, &chats[0].id).unwrap();
    add(&book).expect("room again");
}

#[test]
fn a_tab_is_forgotten_only_through_its_own_book() {
    let store = Store::open(&data_dir("ai-chats-forget")).unwrap();
    let book = add_book(&store, "h1");
    let other = add_book(&store, "h2");
    let chat = store.library.add_ai_chat(&book, &talk(AiAgent::Codex));
    let id = chat.unwrap().id;
    assert_eq!(code(store.library.forget_ai_chat(&other, &id)), "not_found");
    assert_eq!(store.library.ai_chats(&book).unwrap().len(), 1);
    store.library.forget_ai_chat(&book, &id).unwrap();
    assert_eq!(store.library.ai_chats(&book).unwrap(), []);
    assert_eq!(code(store.library.forget_ai_chat(&book, &id)), "not_found");
}

#[test]
fn tabs_go_with_the_annotations_of_the_book() {
    let store = Store::open(&data_dir("ai-chats-book")).unwrap();
    let kept = add_book(&store, "h1");
    let deleted = add_book(&store, "h2");
    for book in [&kept, &deleted] {
        let talk = talk(AiAgent::Claude);
        store.library.add_ai_chat(book, &talk).unwrap();
    }
    store.remove_book(&kept, Annotations::Keep).unwrap();
    store.remove_book(&deleted, Annotations::Delete).unwrap();
    assert_eq!(store.library.ai_chats(&kept).unwrap().len(), 1);
    assert_eq!(store.library.ai_chats(&deleted).unwrap(), []);
    let missing = store.library.add_ai_chat(&new_id(), &talk(AiAgent::Claude));
    assert_eq!(code(missing), "not_found");
}

/// Only the id is kept: the table has no place for the text of a conversation.
#[test]
fn a_version_8_library_gets_the_tabs_and_keeps_its_books() {
    let dir = data_dir("ai-chats-v8");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("readyomu.db");
    let versions = [
        include_str!("../src/store/library_v1.sql"),
        include_str!("../src/store/library_v2.sql"),
        include_str!("../src/store/library_v3.sql"),
        include_str!("../src/store/library_v4.sql"),
        include_str!("../src/store/library_v5.sql"),
        include_str!("../src/store/library_v6.sql"),
        include_str!("../src/store/library_v7.sql"),
        include_str!("../src/store/library_v8.sql"),
    ];
    let conn = migrations::open(&path, &dir.join("backups"), &versions).expect("version 8");
    conn.execute(
        "INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at)
            VALUES ('book', 'h1', 'epub', 'Dom Casmurro', 'dom casmurro', 1, 2)",
        [],
    )
    .unwrap();
    drop(conn);

    let store = Store::open(&dir).unwrap();
    assert_eq!(store.library.book("book").unwrap().title, "Dom Casmurro");
    drop(store);
    assert!(dir.join("backups/readyomu-v8.db").is_file());
    let conn = Connection::open(&path).unwrap();
    let mut columns = conn
        .prepare("SELECT name FROM pragma_table_info('ai_chats')")
        .unwrap();
    let columns: Vec<String> = columns
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<_, _>>()
        .unwrap();
    assert_eq!(
        columns,
        [
            "id",
            "book_id",
            "agent",
            "number",
            "conversation",
            "created_at",
            "updated_at",
            // From version 23: the number of a message, never its text.
            "remembers_from",
        ]
    );
}

// --- The id of a new conversation ----------------------------------------

/// A program named as the agent's, with `script` as its body.
#[cfg(windows)]
fn program(dir: &Path, name: &str, script: &str) -> PathBuf {
    let path = dir.join(format!("{name}.cmd"));
    fs::write(&path, script.replace('\n', "\r\n")).unwrap();
    path
}

#[cfg(unix)]
fn program(dir: &Path, name: &str, script: &str) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let path = dir.join(name);
    fs::write(&path, format!("#!/bin/sh\n{script}")).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    path
}

/// A Codex whose app server says `replies`, then writes what it was asked in
/// `requests.txt`, next to it. Called in any other way, it fails.
fn fake_codex(dir: &Path, replies: &[Value]) -> PathBuf {
    let script = if cfg!(windows) {
        let lines: String = replies
            .iter()
            .map(|reply| format!("@echo {reply}\n"))
            .collect();
        format!(
            "@if not \"%*\"==\"app-server\" exit /b 9\n{lines}@findstr \"^\" > \"%~dp0requests.txt\"\n"
        )
    } else {
        let lines: String = replies
            .iter()
            .map(|reply| format!("echo '{reply}'\n"))
            .collect();
        format!(
            "[ \"$*\" = app-server ] || exit 9\n{lines}cat > \"$(dirname \"$0\")/requests.txt\"\n"
        )
    };
    program(dir, "codex", &script)
}

fn good_replies(thread: &str) -> [Value; 5] {
    [
        json!({ "id": 1, "result": { "userAgent": "codex" } }),
        json!({ "method": "thread/started", "params": {} }),
        // A question of the server, with an id of its own: not an answer.
        json!({ "id": 2, "method": "something/ask", "params": {} }),
        json!({ "id": 2, "result": { "thread": { "id": thread } } }),
        json!({ "id": 3, "result": {} }),
    ]
}

#[test]
fn codex_is_asked_for_a_named_conversation_in_the_folder_of_the_book() {
    let dir = folder("codex");
    let session = folder("codex session");
    let codex = fake_codex(&dir, &good_replies(THREAD));
    let talk = codex_conversation(&codex, &session, PATIENCE).expect("a conversation");
    assert_eq!(talk, Conversation::new(AiAgent::Codex, THREAD).unwrap());

    let asked = fs::read_to_string(dir.join("requests.txt")).unwrap();
    let asked: Vec<Value> = asked
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let methods: Vec<_> = asked
        .iter()
        .map(|m| m["method"].as_str().unwrap())
        .collect();
    assert_eq!(
        methods,
        [
            "initialize",
            "initialized",
            "thread/start",
            "thread/name/set"
        ]
    );
    assert_eq!(asked[2]["params"], json!({ "cwd": session }));
    // Without a name, Codex does not save a conversation with no message.
    assert_eq!(
        asked[3]["params"],
        json!({ "threadId": THREAD, "name": "ReadYomu" })
    );
}

#[test]
fn codex_that_cannot_give_a_conversation_gives_none() {
    let session = folder("codex refused session");
    let refused = json!({ "id": 2, "error": { "code": -32600, "message": "no" } });
    let unnamed = json!({ "id": 3, "error": { "code": -32600, "message": "no rollout" } });
    let [hello, _, _, started, _] = good_replies(THREAD);
    let [_, _, _, odd, named] = good_replies("x'; calc");
    for (name, replies) in [
        ("silent", vec![]),
        ("refused", vec![hello.clone(), refused]),
        // As an older Codex, which only saves after the first message.
        ("unnamed", vec![hello.clone(), started, unnamed]),
        ("odd", vec![hello, odd, named]),
    ] {
        let codex = fake_codex(&folder(&format!("codex {name}")), &replies);
        let start = Instant::now();
        let talk = codex_conversation(&codex, &session, Duration::from_secs(3));
        assert_eq!(talk, None, "{name}");
        // The limit is 3 s; the rest is for a busy computer to start and end it.
        let took = start.elapsed();
        assert!(took < PATIENCE, "{name}: {took:?}");
    }
    let missing = folder("codex missing").join("codex.exe");
    assert_eq!(codex_conversation(&missing, &session, PATIENCE), None);
}

/// A script installed after the app started calls programs only the new PATH has.
#[test]
fn codex_gets_the_path_of_a_terminal_opened_now() {
    let dir = folder("codex path");
    let script = if cfg!(windows) {
        "@echo %PATH%> \"%~dp0path.txt\"\n"
    } else {
        "echo \"$PATH\" > \"$(dirname \"$0\")/path.txt\"\n"
    };
    let codex = program(&dir, "codex", script);
    let now = std::env::var_os("PATH").unwrap_or_default();
    let mut folders = vec![PathBuf::from("only-in-the-new-path")];
    folders.extend(std::env::split_paths(&now));
    let path = std::env::join_paths(folders).unwrap();
    let codex = Codex {
        program: &codex,
        path: Some(&path),
        home: None,
        timeout: PATIENCE,
    };
    assert_eq!(codex.new_conversation(&dir), None);
    let seen = fs::read_to_string(dir.join("path.txt")).unwrap();
    assert!(seen.contains("only-in-the-new-path"), "{seen}");
}

/// It ends with everything it started, as a check of the login does. The program
/// would live for 5 s, and only then write the file (hence the `&&`).
#[test]
fn codex_that_hangs_is_ended() {
    let dir = folder("codex hangs");
    let script = if cfg!(windows) {
        "@cmd /c \"ping -n 6 127.0.0.1 >nul && echo alive> \"%~dp0alive.txt\"\"\n"
    } else {
        "( sleep 5; touch \"$(dirname \"$0\")/alive.txt\" ) &\nwait\n"
    };
    let codex = program(&dir, "codex", script);
    let talk = codex_conversation(&codex, &dir, Duration::from_millis(500));
    assert_eq!(talk, None);
    std::thread::sleep(Duration::from_secs(8));
    assert!(!dir.join("alive.txt").exists(), "a program lived on");
}

/// Claude Code and OpenCode take the id the app gives: nothing runs.
#[test]
fn claude_and_opencode_take_an_id_made_here() {
    let dir = folder("made here");
    let missing = dir.join("missing.exe");
    for agent in [AiAgent::Claude, AiAgent::Opencode] {
        let make = || new_conversation(agent, &missing, None, &dir).expect("an id");
        let (one, two) = (make(), make());
        assert_eq!(one.agent(), agent);
        assert_ne!(one, two);
        assert_eq!(Conversation::new(agent, one.id()), Ok(one.clone()));
    }
}

fn claude_saves(home: &Path, conversation: &str) {
    let project = home.join("projects").join("C--Data-sessions-b1");
    fs::create_dir_all(&project).unwrap();
    fs::write(project.join(format!("{conversation}.jsonl")), "").unwrap();
}

#[test]
fn a_conversation_of_claude_is_found_by_the_name_of_its_file() {
    let dir = folder("claude home");
    let home = ClaudeHome::of_terminal();
    home.set(dir.clone());
    let talk = talk(AiAgent::Claude);
    assert!(!home.has(&talk), "no folder at all");
    claude_saves(&dir, &new_id());
    assert!(!home.has(&talk), "only another one");
    claude_saves(&dir, talk.id());
    assert!(home.has(&talk));
}

/// The terminal may have another folder than the app, and it may change while the
/// app is open: on Windows it comes from the registry.
#[test]
fn the_folder_of_claude_is_the_one_of_the_terminal_of_now() {
    let (old, new) = (folder("claude old"), folder("claude new"));
    let now = Arc::new(Mutex::new(old));
    let read = Arc::clone(&now);
    let home = ClaudeHome::reading(move || Some(read.lock().unwrap().clone().into()));
    let talk = talk(AiAgent::Claude);
    claude_saves(&new, talk.id());
    assert!(!home.has(&talk), "only in the folder of later");
    *now.lock().unwrap() = new;
    assert!(home.has(&talk));
}

/// `TERM` is set by the app only for the terminal.
#[test]
fn a_variable_is_read_from_the_terminal_and_not_from_the_app() {
    assert_eq!(environment("TERM"), Some("xterm-256color".into()));
    assert_eq!(environment("READYOMU_NOT_SET"), None);
}

/// Outside Windows the files of the user's shell may set it. They may also print.
#[test]
fn a_shell_tells_its_variable_among_what_its_files_print() {
    let dir = folder("shell");
    let said = "welcome\n\nreadyomu=C:/my claude\nbye\n";
    let echo = |text: &str| -> String {
        let print = if cfg!(windows) { "@echo " } else { "echo " };
        let quote = if cfg!(windows) { "" } else { "'" };
        let lines = text.lines().filter(|line| !line.is_empty());
        lines
            .map(|line| format!("{print}{quote}{line}{quote}\n"))
            .collect()
    };
    let shell = program(&dir, "loud", &echo(said));
    let ask = |shell: &Path| ask_shell(shell, "CLAUDE_CONFIG_DIR", PATIENCE);
    assert_eq!(ask(&shell), Some("C:/my claude".into()));
    let unset = program(&dir, "unset", &echo("welcome\nreadyomu=\n"));
    assert_eq!(ask(&unset), None);
    assert_eq!(ask(&dir.join("missing.exe")), None);
}

fn gone(id: u64) -> Value {
    let message = format!("thread not loaded: {THREAD}");
    json!({ "id": id, "error": { "code": -32600, "message": message } })
}

const NEW_THREAD: &str = "01a2ab45-df72-7b10-9445-95cc46c7461f";

/// The answers of a Codex that no longer has the conversation, and gives another.
fn moved_on() -> [Value; 4] {
    [
        json!({ "id": 1, "result": {} }),
        gone(2),
        json!({ "id": 3, "result": { "thread": { "id": NEW_THREAD } } }),
        json!({ "id": 4, "result": {} }),
    ]
}

#[test]
fn codex_is_asked_whether_it_still_has_the_conversation() {
    let session = folder("codex kept session");
    let talk = Conversation::new(AiAgent::Codex, THREAD).unwrap();
    let new = Conversation::new(AiAgent::Codex, NEW_THREAD).unwrap();
    let hello = json!({ "id": 1, "result": {} });
    let refused = |text: &str| json!({ "id": 2, "error": { "code": -32600, "message": text } });
    for (name, replies, expected) in [
        ("kept", good_replies(THREAD).to_vec(), GoOn::Same),
        ("gone", moved_on().to_vec(), GoOn::New(new)),
        ("lost", vec![hello.clone(), gone(2)], GoOn::Lost),
        // It could not tell: going back is still tried, nothing is given up.
        ("silent", vec![], GoOn::Same),
        ("old", vec![hello, refused("unknown variant")], GoOn::Same),
    ] {
        let dir = folder(&format!("codex go on {name}"));
        let codex = Codex {
            program: &fake_codex(&dir, &replies),
            path: None,
            home: None,
            timeout: Duration::from_secs(3),
        };
        assert_eq!(codex.go_on(&talk, &session), expected, "{name}");
        if name == "kept" {
            let asked = fs::read_to_string(dir.join("requests.txt")).unwrap();
            let read: Value = serde_json::from_str(asked.lines().nth(2).unwrap()).unwrap();
            assert_eq!(read["method"], "thread/read");
            // The id alone: never the messages.
            assert_eq!(read["params"], json!({ "threadId": THREAD }));
        }
    }
}

/// Otherwise the conversation would be made where the terminal does not look.
#[test]
fn codex_is_asked_in_the_folder_the_terminal_has() {
    let dir = folder("codex home");
    let script = if cfg!(windows) {
        "@echo %CODEX_HOME%> \"%~dp0home.txt\"\n"
    } else {
        "echo \"$CODEX_HOME\" > \"$(dirname \"$0\")/home.txt\"\n"
    };
    let codex = Codex {
        program: &program(&dir, "codex", script),
        path: None,
        home: Some("my-codex".into()),
        timeout: PATIENCE,
    };
    assert_eq!(codex.new_conversation(&dir), None);
    let home = fs::read_to_string(dir.join("home.txt")).unwrap();
    assert_eq!(home.trim(), "my-codex");
}

// --- The commands of the window ------------------------------------------

struct Setup {
    app: TestApp,
    dir: PathBuf,
    programs: PathBuf,
    claude_home: PathBuf,
    book: String,
}

fn setup(test: &str) -> Setup {
    let dir = data_dir(&format!("ai-chats-ipc-{test}"));
    let app = TestApp::start(&dir);
    let programs = folder(&format!("programs {test}"));
    let sidecar = programs.join("readyomu-mcp.exe");
    fs::write(&sidecar, "").unwrap();
    app.0.state::<McpSidecar>().set(Some(sidecar));
    let claude_home = folder(&format!("claude home {test}"));
    app.0.state::<ClaudeHome>().set(claude_home.clone());
    let book = add_book(app.0.state::<Database>().store().unwrap(), "h1");
    let setup = Setup {
        app,
        dir,
        programs,
        claude_home,
        book,
    };
    setup.use_program("claude", &program(&setup.programs, "claude", ""));
    setup.use_program("opencode", &program(&setup.programs, "opencode", ""));
    setup
}

impl Setup {
    fn use_program(&self, agent: &str, path: &Path) {
        let body = json!({ "agent": agent, "path": path });
        self.app.invoke("set_ai_agent_path", body).unwrap();
    }

    fn command(&self, agent: &str, action: &str, chat: Value) -> Result<Value, Value> {
        let body = json!({ "bookId": self.book, "agent": agent, "action": action, "chatId": chat });
        self.app.invoke("ai_agent_command", body)
    }

    fn start(&self, agent: &str) -> Value {
        self.command(agent, "start", Value::Null).unwrap()
    }

    fn go_on(&self, chat: &Value) -> Value {
        let agent = chat["agent"].as_str().expect("a tab");
        self.command(agent, "continue", chat["id"].clone()).unwrap()
    }

    fn list(&self) -> Value {
        let body = json!({ "bookId": self.book });
        self.app.invoke("list_ai_chats", body).unwrap()
    }

    fn saved(&self) -> Vec<AiChat> {
        let database = self.app.0.state::<Database>();
        let store = database.store().unwrap();
        store.library.ai_chats(&self.book).unwrap()
    }
}

fn refused(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

fn has(answer: &Value, text: &str) -> bool {
    answer["line"].as_str().expect("a line").contains(text)
}

#[test]
fn other_windows_cannot_call_the_commands() {
    let setup = setup("acl");
    let other = setup.app.open("other");
    for (cmd, body) in [
        ("list_ai_chats", json!({ "bookId": setup.book })),
        (
            "forget_ai_chat",
            json!({ "bookId": setup.book, "chatId": new_id() }),
        ),
    ] {
        let result = setup.app.invoke_from(LOCAL_URL, &other, cmd, body);
        assert_denied_by_acl(result);
    }
}

#[test]
fn a_started_chat_is_a_saved_tab_without_the_id_of_its_conversation() {
    let setup = setup("saved");
    let one = setup.start("claude");
    let two = setup.start("claude");
    assert_eq!(one["fresh"], false);
    let list = setup.list();
    assert_eq!(list, json!([one["chat"], two["chat"]]));
    let saved = setup.saved();
    assert_eq!(names(&saved), [(AiAgent::Claude, 1), (AiAgent::Claude, 2)]);
    for (chat, answer) in saved.iter().zip([&one, &two]) {
        let id = chat.conversation.id();
        assert!(has(answer, &format!("--session-id '{id}'")), "{answer}");
        assert!(!list.to_string().contains(id), "the window got the id");
        let tab = json!({ "id": chat.id, "agent": "claude", "number": chat.number });
        assert_eq!(answer["chat"], tab);
    }
    let ids: HashSet<_> = saved.iter().map(|chat| chat.conversation.id()).collect();
    assert_eq!(ids.len(), 2, "each tab has its own conversation");
}

#[test]
fn login_saves_no_tab() {
    let setup = setup("login");
    let answer = setup.command("claude", "login", Value::Null).unwrap();
    assert!(has(&answer, "auth login"), "{answer}");
    assert_eq!(answer["chat"], Value::Null);
    assert_eq!(setup.list(), json!([]));
}

#[test]
fn claude_goes_back_to_the_conversation_of_each_tab() {
    let setup = setup("claude");
    let chats = [setup.start("claude"), setup.start("claude")].map(|answer| answer["chat"].clone());
    let saved = setup.saved();
    assert_eq!(saved.len(), 2);
    for (chat, saved) in chats.iter().zip(&saved) {
        let id = saved.conversation.id();
        claude_saves(&setup.claude_home, id);
        let answer = setup.go_on(chat);
        assert!(has(&answer, &format!("--resume '{id}'")), "{answer}");
        assert!(has(&answer, "--mcp-config"), "{answer}");
        assert_eq!(answer["fresh"], false);
        assert_eq!(&answer["chat"], chat);
    }
    assert_eq!(setup.saved(), saved, "nothing new is saved");
}

/// Never used, or already deleted by Claude Code: a new one takes the same id,
/// and the window is told.
#[test]
fn a_conversation_claude_no_longer_has_starts_again() {
    let setup = setup("gone");
    let chat = setup.start("claude")["chat"].clone();
    let answer = setup.go_on(&chat);
    let saved = setup.saved();
    let id = saved[0].conversation.id();
    assert!(has(&answer, &format!("--session-id '{id}'")), "{answer}");
    assert_eq!(answer["fresh"], true);
}

#[test]
fn codex_and_opencode_go_back_to_their_conversation() {
    let setup = setup("others");
    let codex = fake_codex(&setup.programs, &good_replies(THREAD));
    setup.use_program("codex", &codex);
    let codex = setup.start("codex");
    let opencode = setup.start("opencode");
    let saved = setup.saved();
    assert_eq!(names(&saved), [(AiAgent::Codex, 1), (AiAgent::Opencode, 1)]);
    let resume = format!(" resume '{THREAD}' -c ");
    let session = format!("--session '{}'", saved[1].conversation.id());
    for (first, text) in [(codex, resume), (opencode, session)] {
        assert!(has(&first, &text), "{first}");
        let again = setup.go_on(&first["chat"]);
        assert!(has(&again, &text), "{again}");
        assert_eq!(again["fresh"], false);
    }
}

/// Deleted in Codex: `codex resume` would fail every time.
#[test]
fn a_conversation_codex_no_longer_has_starts_again_in_the_same_tab() {
    let setup = setup("codex-gone");
    let codex = fake_codex(&setup.programs, &good_replies(THREAD));
    setup.use_program("codex", &codex);
    let chat = setup.start("codex")["chat"].clone();

    fake_codex(&setup.programs, &moved_on());
    let answer = setup.go_on(&chat);
    assert!(
        has(&answer, &format!(" resume '{NEW_THREAD}' ")),
        "{answer}"
    );
    assert_eq!(answer["fresh"], true);
    assert_eq!(answer["chat"], chat, "the same tab");
    assert_eq!(setup.saved()[0].conversation.id(), NEW_THREAD);

    // No other could be made: it starts as a chat that is not saved.
    let hello = json!({ "id": 1, "result": {} });
    let message = format!("thread not loaded: {NEW_THREAD}");
    let gone = json!({ "id": 2, "error": { "code": -32600, "message": message } });
    fake_codex(&setup.programs, &[hello, gone]);
    let answer = setup.go_on(&chat);
    assert!(!has(&answer, "resume"), "{answer}");
    assert_eq!(answer["chat"], Value::Null);
    assert_eq!(answer["fresh"], true);
    assert_eq!(setup.list(), json!([chat]), "the tab stays, to try again");
}

/// The chat still starts, as before; the window tells it cannot be continued.
#[test]
fn codex_without_a_conversation_starts_and_is_not_saved() {
    let setup = setup("plan-b");
    setup.use_program("codex", &program(&setup.programs, "codex", ""));
    let answer = setup.start("codex");
    assert!(has(&answer, "mcp_servers.readyomu.command="), "{answer}");
    assert!(!has(&answer, "resume"), "{answer}");
    assert_eq!(answer["chat"], Value::Null);
    assert_eq!(setup.list(), json!([]));
}

#[test]
fn only_a_saved_tab_of_this_book_and_program_goes_on() {
    let setup = setup("bad");
    let chat = setup.start("claude")["chat"].clone();
    assert!(chat["id"].is_string(), "{chat}");
    let database = setup.app.0.state::<Database>();
    let store = database.store().unwrap();
    let other = add_book(store, "h2");
    let elsewhere = store.library.add_ai_chat(&other, &talk(AiAgent::Claude));
    let elsewhere = json!(elsewhere.unwrap().id);
    for (agent, action, id, code) in [
        ("claude", "continue", json!(new_id()), "ai_chat_not_found"),
        ("claude", "continue", elsewhere, "ai_chat_not_found"),
        ("codex", "continue", chat["id"].clone(), "ai_chat_not_found"),
        ("claude", "continue", Value::Null, "invalid_value"),
        ("claude", "start", chat["id"].clone(), "invalid_value"),
        ("claude", "login", chat["id"].clone(), "invalid_value"),
    ] {
        // Codex must be installed for the tab to be what is wrong.
        setup.use_program("codex", &program(&setup.programs, "codex", ""));
        let answer = setup.command(agent, action, id.clone());
        assert_eq!(answer, refused(code), "{agent} {action} {id}");
    }
}

#[test]
fn a_forgotten_tab_is_gone_and_its_folder_stays() {
    let setup = setup("forget");
    let chat = setup.start("claude")["chat"].clone();
    let forget = |book: &str| {
        let body = json!({ "bookId": book, "chatId": chat["id"] });
        setup.app.invoke("forget_ai_chat", body)
    };
    let store = setup.app.0.state::<Database>();
    let other = add_book(store.store().unwrap(), "h2");
    assert_eq!(forget(&other), refused("ai_chat_not_found"));
    assert_eq!(forget("../x"), refused("invalid_book_id"));
    assert_eq!(setup.list(), json!([chat]));
    forget(&setup.book).unwrap();
    assert_eq!(setup.list(), json!([]));
    assert_eq!(forget(&setup.book), refused("ai_chat_not_found"));
    assert!(setup.dir.join("sessions").join(&setup.book).is_dir());
}

/// Past the limit nothing runs: Codex is not left with a lost conversation.
#[test]
fn a_seventh_tab_is_refused_before_anything_runs() {
    let setup = setup("limit");
    let codex = fake_codex(&setup.programs, &good_replies(THREAD));
    setup.use_program("codex", &codex);
    for _ in 0..MAX_AI_CHATS {
        setup.start("claude");
    }
    let seventh = setup.command("codex", "start", Value::Null);
    assert_eq!(seventh, refused("ai_chat_limit"));
    assert!(!setup.programs.join("requests.txt").exists());
}

/// Two starts at once for the last place: only one asks Codex for a conversation,
/// so none is left in its history without a tab.
#[test]
fn two_starts_at_once_never_leave_a_lost_conversation() {
    let setup = setup("race");
    let delay = if cfg!(windows) {
        "@echo call>> \"%~dp0calls.txt\"\n@ping -n 3 127.0.0.1 >nul\n"
    } else {
        "echo call >> \"$(dirname \"$0\")/calls.txt\"\nsleep 2\n"
    };
    let codex = fake_codex(&setup.programs, &good_replies(THREAD));
    let script = fs::read_to_string(&codex).unwrap();
    let body = script.trim_start_matches("#!/bin/sh\n");
    let codex = program(
        &setup.programs,
        "codex",
        &format!("{delay}{}", body.replace("\r\n", "\n")),
    );
    setup.use_program("codex", &codex);
    for _ in 1..MAX_AI_CHATS {
        setup.start("claude");
    }
    let body = json!({ "bookId": setup.book, "agent": "codex", "action": "start", "chatId": null });
    let starts = [(); 2].map(|()| {
        let (window, body) = (setup.app.main(), body.clone());
        thread::spawn(move || invoke_on(LOCAL_URL, &window, "ai_agent_command", body))
    });
    let answers = starts.map(|start| start.join().unwrap());
    let limit = refused("ai_chat_limit");
    assert_eq!(answers.iter().filter(|answer| **answer == limit).count(), 1);
    let calls = fs::read_to_string(setup.programs.join("calls.txt")).unwrap();
    assert_eq!(calls.lines().count(), 1, "a conversation without a tab");
    assert_eq!(setup.saved().len(), MAX_AI_CHATS);
}

// --- "Explain with AI" in a new chat ---

impl Setup {
    fn ask(&self, agent: &str, action: &str, chat: Value, ask: &str) -> Result<Value, Value> {
        let body = json!({
            "bookId": self.book, "agent": agent, "action": action, "chatId": chat, "ask": ask,
        });
        self.app.invoke("ai_agent_command", body)
    }
}

#[test]
fn a_new_chat_starts_with_the_request_on_its_line() {
    let setup = setup("ask");
    let codex = fake_codex(&setup.programs, &good_replies(THREAD));
    setup.use_program("codex", &codex);
    for (agent, request) in [
        ("claude", " -- '/mcp__readyomu__explain_selection'"),
        ("codex", " '$readyomu-explain-selection'"),
        (
            "opencode",
            " --prompt 'Use the skill readyomu-explain-selection.'",
        ),
    ] {
        let answer = setup.ask(agent, "start", Value::Null, "explain_selection");
        let answer = answer.unwrap();
        let line = answer["line"].as_str().unwrap();
        assert!(line.ends_with(request), "{line}");
        assert_eq!(answer["chat"]["agent"], agent);
    }
    // Going back to the tab does not ask again.
    let back = setup.go_on(&setup.list()[1]);
    assert!(!has(&back, "explain"), "{back}");
}

#[test]
fn only_a_new_chat_takes_a_request_and_only_a_known_one() {
    let setup = setup("ask-refused");
    let tab = setup.start("claude")["chat"]["id"].clone();
    for (action, chat, ask) in [
        ("login", Value::Null, "explain_selection"),
        ("continue", tab, "explain_selection"),
        ("start", Value::Null, "explain"),
        ("start", Value::Null, "x' ; calc #"),
        ("start", Value::Null, ""),
    ] {
        let answer = setup.ask("claude", action, chat, ask);
        assert_eq!(answer, refused("invalid_value"), "{action} {ask}");
    }
    assert_eq!(setup.saved().len(), 1, "a refused request opens no tab");
}

/// A chat that is not saved starts again with the same line: the request goes only once.
#[test]
fn the_line_to_start_again_does_not_ask_again() {
    let setup = setup("ask-again");
    let codex = fake_codex(&setup.programs, &[]);
    setup.use_program("codex", &codex);
    let asked = setup.ask("codex", "start", Value::Null, "explain_selection");
    let asked = asked.unwrap();
    assert_eq!(asked["chat"], Value::Null, "{asked}");
    let line = asked["line"].as_str().unwrap();
    let again = asked["again"]
        .as_str()
        .expect("the line without the request");
    assert!(line.starts_with(again) && line != again, "{asked}");
    assert!(!again.contains("explain-selection"), "{again}");
    let plain = setup.start("claude");
    assert_eq!(plain["again"], plain["line"]);
}

/// The files of the session folder have one name for every start.
#[test]
fn chats_of_a_book_that_go_on_together_all_start() {
    let setup = setup("together");
    let tabs: Vec<Value> = (0..4)
        .map(|_| setup.start("claude")["chat"].clone())
        .collect();
    let dir = setup.dir.join("sessions").join(&setup.book);
    std::thread::scope(|scope| {
        for _ in &tabs {
            scope.spawn(|| {
                for _ in 0..40 {
                    agents::write_guide(&dir, UiLanguage::PtBr, BookFormat::Epub).unwrap();
                    agents::write_skills(&dir).unwrap();
                }
            });
        }
    });
    for tab in &tabs {
        setup.go_on(tab);
    }
}

/// Only a request in Codex or OpenCode needs the skill files.
#[test]
fn a_skill_file_that_cannot_be_written_does_not_stop_a_chat() {
    let setup = setup("no-skills");
    let dir = setup.dir.join("sessions").join(&setup.book);
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join(".agents"), "a file in the place of the folder").unwrap();
    assert!(setup.command("claude", "start", Value::Null).is_ok());
    let explain = "explain_selection";
    assert!(setup.ask("claude", "start", Value::Null, explain).is_ok());
    let asked = setup.ask("opencode", "start", Value::Null, explain);
    assert_eq!(asked, refused("ai_config_not_saved"));
}
