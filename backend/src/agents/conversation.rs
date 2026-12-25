//! The id of a new conversation, and whether the program still has an old one.
//! Claude Code and OpenCode take an id made here. Codex makes its own, so the app
//! asks for it before the chat starts, through the program's own app server, on
//! its standard input and output.

use std::{
    env,
    ffi::{OsStr, OsString},
    fs,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::{
        Mutex, PoisonError,
        mpsc::{self, Receiver},
    },
    thread,
    time::{Duration, Instant},
};

use readyomu_domain::{AiAgent, Conversation};
use serde_json::{Value, json};

use super::login::{end_tree, hide_window};
use crate::{pty, store::new_id};

/// Codex takes a second or two to create a conversation; past this, the chat
/// starts without one the app can go back to.
pub const CODEX_TIMEOUT: Duration = Duration::from_secs(10);
/// How long the server has to end by itself once its input closes.
const GOODBYE: Duration = Duration::from_secs(2);
const POLL: Duration = Duration::from_millis(20);
/// Its name in the user's own list of Codex.
const CONVERSATION_NAME: &str = "ReadYomu";

/// Reads a variable of the terminal, as it is now.
type ReadFolder = Box<dyn Fn() -> Option<OsString> + Send + Sync>;

/// The folder where Claude Code keeps its data, as the terminal has it: another
/// `CLAUDE_CONFIG_DIR` than the one of the app is common. Tests set their own.
pub struct ClaudeHome(Mutex<ReadFolder>);

impl ClaudeHome {
    pub fn of_terminal() -> Self {
        Self::reading(|| pty::environment("CLAUDE_CONFIG_DIR"))
    }

    /// `read` gives the `CLAUDE_CONFIG_DIR` of the terminal, on every use.
    pub fn reading(read: impl Fn() -> Option<OsString> + Send + Sync + 'static) -> Self {
        Self(Mutex::new(Box::new(read)))
    }

    pub fn set(&self, home: PathBuf) {
        let read = move || Some(home.clone().into());
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Box::new(read);
    }

    fn folder(&self) -> Option<PathBuf> {
        let given = self.0.lock().unwrap_or_else(PoisonError::into_inner)();
        given
            .filter(|dir| !dir.is_empty())
            .map(PathBuf::from)
            .or_else(|| env::home_dir().map(|home| home.join(".claude")))
    }

    /// Whether Claude Code has this conversation: only the name of its file is
    /// looked for, the file is never opened.
    pub fn has(&self, conversation: &Conversation) -> bool {
        let Some(projects) = self.folder().map(|home| home.join("projects")) else {
            return false;
        };
        let name = format!("{}.jsonl", conversation.id());
        // One folder for each place where the program was opened.
        fs::read_dir(projects).is_ok_and(|mut folders| {
            folders.any(|folder| folder.is_ok_and(|folder| folder.path().join(&name).is_file()))
        })
    }
}

/// The conversation a new chat starts with; `None` when the program could not
/// give one, and then the chat cannot be continued later. `path`: the PATH of the
/// program (see `login_status_in`).
pub fn new_conversation(
    agent: AiAgent,
    program: &Path,
    path: Option<&OsStr>,
    session_dir: &Path,
) -> Option<Conversation> {
    match agent {
        AiAgent::Claude => Conversation::new(agent, &new_id()).ok(),
        AiAgent::Opencode => {
            let id = format!("ses_{}", new_id().replace('-', ""));
            Conversation::new(agent, &id).ok()
        }
        AiAgent::Codex => Codex::of_terminal(program, path).new_conversation(session_dir),
    }
}

/// Codex, asked through its app server.
pub struct Codex<'a> {
    pub program: &'a Path,
    /// Its PATH; `None` for the one of the app.
    pub path: Option<&'a OsStr>,
    /// Where it keeps its data (`CODEX_HOME`), when it is not its usual folder.
    pub home: Option<OsString>,
    pub timeout: Duration,
}

/// What a saved tab goes back to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GoOn {
    /// Its conversation.
    Same,
    /// Codex no longer has it: this new one.
    New(Conversation),
    /// Codex no longer has it, and gave no other.
    Lost,
}

impl<'a> Codex<'a> {
    /// With the folder the terminal has, where `codex resume` will look.
    pub fn of_terminal(program: &'a Path, path: Option<&'a OsStr>) -> Self {
        Self {
            program,
            path,
            home: pty::environment("CODEX_HOME"),
            timeout: CODEX_TIMEOUT,
        }
    }

    pub fn new_conversation(&self, session_dir: &Path) -> Option<Conversation> {
        let mut server = AppServer::start(self)?;
        server.hello()?;
        let conversation = server.new_conversation(session_dir)?;
        server.finish();
        // Dropped, it ends whatever still runs.
        Some(conversation)
    }

    /// Whether Codex still has `talk`; if not, a new conversation in
    /// `session_dir`. When it cannot tell, going back is still tried.
    pub fn go_on(&self, talk: &Conversation, session_dir: &Path) -> GoOn {
        let Some(mut server) = AppServer::start(self) else {
            return GoOn::Same;
        };
        if server.hello().is_none() || !server.lost(talk) {
            server.finish();
            return GoOn::Same;
        }
        let Some(new) = server.new_conversation(session_dir) else {
            return GoOn::Lost;
        };
        server.finish();
        GoOn::New(new)
    }
}

/// Asks Codex for a new conversation in `session_dir`.
pub fn codex_conversation(
    program: &Path,
    session_dir: &Path,
    timeout: Duration,
) -> Option<Conversation> {
    let codex = Codex {
        program,
        path: None,
        home: None,
        timeout,
    };
    codex.new_conversation(session_dir)
}

/// `codex app-server`: one JSON message in each line, both ways.
struct AppServer {
    child: Child,
    /// Closed, it tells the server to end.
    input: Option<ChildStdin>,
    answers: Receiver<Value>,
    deadline: Instant,
    /// The id of the last question.
    asked: u64,
}

impl AppServer {
    fn start(codex: &Codex) -> Option<Self> {
        let mut command = Command::new(codex.program);
        command
            .arg("app-server")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        if let Some(path) = codex.path {
            command.env("PATH", path);
        }
        if let Some(home) = &codex.home {
            command.env("CODEX_HOME", home);
        }
        // As in the check of the login: never where the app started.
        if let Some(dir) = codex.program.parent().filter(|dir| dir.is_dir()) {
            command.current_dir(dir);
        }
        hide_window(&mut command);
        let mut child = command.spawn().ok()?;
        let input = child.stdin.take();
        let answers = answers_of(child.stdout.take());
        Some(Self {
            child,
            input,
            answers,
            deadline: Instant::now() + codex.timeout,
            asked: 0,
        })
    }

    fn hello(&mut self) -> Option<()> {
        let client = json!({
            "name": "readyomu",
            "title": "ReadYomu",
            "version": env!("CARGO_PKG_VERSION"),
        });
        self.ask("initialize", json!({ "clientInfo": client }))?;
        self.send(&json!({ "method": "initialized" }))
    }

    /// Whether Codex says it does not have `talk`. The question brings its details,
    /// never its messages. An older Codex refuses the question itself, without the
    /// id: that says nothing of the conversation.
    fn lost(&mut self, talk: &Conversation) -> bool {
        let answer = self.answer("thread/read", json!({ "threadId": talk.id() }));
        let message = answer.as_ref().and_then(|a| a["error"]["message"].as_str());
        message.is_some_and(|message| message.contains(talk.id()))
    }

    fn new_conversation(&mut self, session_dir: &Path) -> Option<Conversation> {
        let started = self.ask("thread/start", json!({ "cwd": session_dir.to_str()? }))?;
        let id = started["thread"]["id"].as_str()?;
        let conversation = Conversation::new(AiAgent::Codex, id).ok()?;
        // The name makes Codex save it now; without one, it waits for the first
        // message and could not go back to it before that.
        let name = json!({ "threadId": id, "name": CONVERSATION_NAME });
        self.ask("thread/name/set", name)?;
        Some(conversation)
    }

    /// The result; `None` for a refusal, a server gone or no time left.
    fn ask(&mut self, method: &str, params: Value) -> Option<Value> {
        let mut answer = self.answer(method, params)?;
        answer.get_mut("result").map(Value::take)
    }

    /// The whole answer, a refusal too; `None` for a server gone or no time left.
    fn answer(&mut self, method: &str, params: Value) -> Option<Value> {
        self.asked += 1;
        let id = self.asked;
        self.send(&json!({ "id": id, "method": method, "params": params }))?;
        loop {
            let left = self.deadline.saturating_duration_since(Instant::now());
            let answer = self.answers.recv_timeout(left).ok()?;
            if answer["id"] == id {
                return Some(answer);
            }
        }
    }

    fn send(&mut self, message: &Value) -> Option<()> {
        let input = self.input.as_mut()?;
        writeln!(input, "{message}").ok()?;
        input.flush().ok()
    }

    /// Lets the server end by itself, for a while.
    fn finish(&mut self) {
        self.input = None;
        let start = Instant::now();
        while matches!(self.child.try_wait(), Ok(None)) && start.elapsed() < GOODBYE {
            thread::sleep(POLL);
        }
    }
}

impl Drop for AppServer {
    fn drop(&mut self) {
        if !matches!(self.child.try_wait(), Ok(Some(_))) {
            end_tree(&mut self.child);
        }
    }
}

/// The answers of the server as they come, read apart so waiting has a limit.
/// Its notices and its own questions, which have a method, are left out.
fn answers_of(output: Option<ChildStdout>) -> Receiver<Value> {
    let (sender, answers) = mpsc::channel();
    if let Some(output) = output {
        thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                let Ok(message) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                let is_answer = message.get("id").is_some() && message.get("method").is_none();
                if is_answer && sender.send(message).is_err() {
                    return;
                }
            }
        });
    }
    answers
}
