//! The user's AI programs: where they are, whether they have a login (by the
//! exit code of the program's own check, never by reading its files) and the
//! settings the app writes so they start with the ReadYomu server.

mod conversation;
mod find;
mod login;
mod sidecar;

use std::{
    env,
    ffi::{OsStr, OsString},
    fs, io,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
    thread,
};

use portable_pty::CommandBuilder;
use readyomu_domain::{
    AiAgent, AiSettings, BookFormat, CLAUDE_GUIDE, CLAUDE_GUIDE_FILE, GUIDE_FILE, SKILL_FILE,
    SKILL_POLICY_FILE, SKILLS_DIR, StudySkill, UiLanguage, assistant_guide, mcp_config, skill_file,
    skill_policy,
};
use serde::Serialize;

pub use conversation::{
    CODEX_TIMEOUT, ClaudeHome, Codex, GoOn, codex_conversation, new_conversation,
};
pub use find::find_on_path;
pub use login::{LOGIN_TIMEOUT, Login, login_status, login_status_in};
pub(crate) use login::{end_tree, hide_window};
pub use sidecar::{McpSidecar, sidecar_in};

/// What the list shows for one program.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStatus {
    pub agent: AiAgent,
    pub state: AgentState,
    /// Where the program was found.
    pub path: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AgentState {
    NotInstalled,
    NeedsLogin,
    Ready,
    /// Installed; whether it has a login is not known.
    Installed,
}

/// The folders where programs are looked for, as the terminal's shell has them.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SearchPath {
    pub path: Option<OsString>,
    pub pathext: Option<OsString>,
}

/// Reads the search path of now.
type ReadPath = Box<dyn Fn() -> SearchPath + Send + Sync>;

/// Where the search path comes from, read again on every use: a program installed
/// while the app is open is found. Tests set their own.
pub struct ProgramSearch(Mutex<ReadPath>);

impl ProgramSearch {
    pub fn from_env() -> Self {
        Self::reading(current_path)
    }

    /// `read` gives the search path.
    pub fn reading(read: impl Fn() -> SearchPath + Send + Sync + 'static) -> Self {
        Self(Mutex::new(Box::new(read)))
    }

    /// Another source for it.
    pub fn read_with(&self, read: impl Fn() -> SearchPath + Send + Sync + 'static) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Box::new(read);
    }

    pub fn get(&self) -> SearchPath {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)()
    }

    pub fn set(&self, search: SearchPath) {
        self.read_with(move || search.clone());
    }
}

/// The path a terminal opened now gets, then what only the app has. On Windows the
/// first comes from the registry, with what was installed since the app started; the
/// second may hold folders of the session alone, as version managers add.
fn current_path() -> SearchPath {
    let shell = CommandBuilder::new("shell");
    SearchPath {
        path: joined(shell.get_env("PATH"), env::var_os("PATH").as_deref()),
        pathext: shell.get_env("PATHEXT").map(OsString::from),
    }
}

/// The folders of `first`, then those of `second` it does not have.
fn joined(first: Option<&OsStr>, second: Option<&OsStr>) -> Option<OsString> {
    let (Some(first), Some(second)) = (first, second) else {
        return first.or(second).map(OsString::from);
    };
    let mut folders: Vec<PathBuf> = Vec::new();
    for folder in env::split_paths(first).chain(env::split_paths(second)) {
        if !folders.contains(&folder) {
            folders.push(folder);
        }
    }
    // A folder no PATH can hold: the terminal's own still serves.
    Some(env::join_paths(folders).unwrap_or_else(|_| first.to_owned()))
}

/// Where a program is, and whether the user gave that path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Located {
    pub path: PathBuf,
    pub given: bool,
}

/// The program of `agent`: at the path the user gave, or else on the PATH of
/// the app.
pub fn locate(agent: AiAgent, given: Option<&str>) -> Option<Located> {
    locate_in(agent, given, &ProgramSearch::from_env().get())
}

/// The same, on `search`.
pub fn locate_in(agent: AiAgent, given: Option<&str>, search: &SearchPath) -> Option<Located> {
    match given {
        Some(path) => {
            let path = PathBuf::from(path);
            path.is_file().then_some(Located { path, given: true })
        }
        None => {
            let (path, pathext) = (search.path.as_deref(), search.pathext.as_deref());
            let path = find_on_path(agent.program(), path, pathext)?;
            Some(Located { path, given: false })
        }
    }
}

/// The state of every program, checked at the same time.
pub fn statuses(settings: &AiSettings, search: &SearchPath) -> Vec<AgentStatus> {
    thread::scope(|scope| {
        let checks: Vec<_> = AiAgent::ALL
            .map(|agent| scope.spawn(move || status(agent, settings.paths.get(agent), search)))
            .into_iter()
            .collect();
        AiAgent::ALL
            .into_iter()
            .zip(checks)
            .map(|(agent, check)| check.join().unwrap_or_else(|_| not_installed(agent)))
            .collect()
    })
}

fn status(agent: AiAgent, given: Option<&str>, search: &SearchPath) -> AgentStatus {
    let Some(located) = locate_in(agent, given, search) else {
        return not_installed(agent);
    };
    let state = match agent.login_status_args() {
        None => AgentState::Installed,
        Some(args) => {
            match login_status_in(&located.path, args, search.path.as_deref(), LOGIN_TIMEOUT) {
                Login::Ready => AgentState::Ready,
                Login::NeedsLogin => AgentState::NeedsLogin,
                Login::Unknown => AgentState::Installed,
            }
        }
    };
    AgentStatus {
        agent,
        state,
        path: located.path.to_str().map(String::from),
    }
}

fn not_installed(agent: AiAgent) -> AgentStatus {
    AgentStatus {
        agent,
        state: AgentState::NotInstalled,
        path: None,
    }
}

/// Writes, in the session folder, the settings file the program of `agent`
/// reads, if it reads one. Returns its path.
pub fn write_config(
    agent: AiAgent,
    session_dir: &Path,
    sidecar: &Path,
    data_dir: &Path,
) -> io::Result<Option<PathBuf>> {
    let Some(name) = agent.config_file() else {
        return Ok(None);
    };
    let config = mcp_config(agent, utf8(sidecar)?, utf8(data_dir)?);
    let bytes = serde_json::to_vec_pretty(&config)?;
    write_whole(session_dir, name, &bytes).map(Some)
}

/// Writes, in the session folder, the instructions the program reads when it
/// starts, over the ones of the last start.
pub fn write_guide(session_dir: &Path, language: UiLanguage, format: BookFormat) -> io::Result<()> {
    let guide = assistant_guide(language, format);
    write_whole(session_dir, GUIDE_FILE, guide.as_bytes())?;
    write_whole(session_dir, CLAUDE_GUIDE_FILE, CLAUDE_GUIDE.as_bytes())?;
    Ok(())
}

/// Writes, in the session folder, the study skills for the programs that read them as
/// files, over the ones of the last start.
pub fn write_skills(session_dir: &Path) -> io::Result<()> {
    for skill in StudySkill::ALL {
        let dir = session_dir.join(SKILLS_DIR).join(skill.skill_name());
        let texts = [
            (SKILL_FILE, skill_file(skill)),
            (SKILL_POLICY_FILE, skill_policy().to_owned()),
        ];
        for (name, text) in texts {
            let file = dir.join(name);
            fs::create_dir_all(file.parent().unwrap_or(&dir))?;
            write_whole(&dir, name, text.as_bytes())?;
        }
    }
    Ok(())
}

/// Whole or not at all: a program never reads half a file.
fn write_whole(dir: &Path, name: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    // Two chats of a book may start at once, and write the same files.
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    let _one = ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner);
    let file = dir.join(name);
    let part = dir.join(format!("{name}.part"));
    fs::write(&part, bytes)?;
    fs::rename(&part, &file)?;
    Ok(file)
}

fn utf8(path: &Path) -> io::Result<&str> {
    path.to_str()
        .ok_or_else(|| io::ErrorKind::InvalidData.into())
}
