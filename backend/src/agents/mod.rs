//! The user's AI programs: where they are, whether they have a login (by the
//! exit code of the program's own check, never by reading its files) and the
//! settings the app writes so they start with the ReadYomu server.

mod find;
mod login;
mod sidecar;

use std::{
    env,
    ffi::OsString,
    fs, io,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
    thread,
};

use readyomu_domain::{AiAgent, AiSettings, mcp_config};
use serde::Serialize;

pub use find::find_on_path;
pub use login::{LOGIN_TIMEOUT, Login, login_status};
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

/// Where the search path comes from. Tests set their own.
pub struct ProgramSearch(Mutex<ReadPath>);

impl ProgramSearch {
    pub fn from_env() -> Self {
        Self::reading(|| SearchPath {
            path: env::var_os("PATH"),
            pathext: env::var_os("PATHEXT"),
        })
    }

    /// `read` gives the search path.
    pub fn reading(read: impl Fn() -> SearchPath + Send + Sync + 'static) -> Self {
        let search = Self(Mutex::new(Box::new(SearchPath::default)));
        search.read_with(read);
        search
    }

    /// Another source for it.
    pub fn read_with(&self, read: impl Fn() -> SearchPath + Send + Sync + 'static) {
        self.set(read());
    }

    pub fn get(&self) -> SearchPath {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)()
    }

    pub fn set(&self, search: SearchPath) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Box::new(move || search.clone());
    }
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
        Some(args) => match login_status(&located.path, args, LOGIN_TIMEOUT) {
            Login::Ready => AgentState::Ready,
            Login::NeedsLogin => AgentState::NeedsLogin,
            Login::Unknown => AgentState::Installed,
        },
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
    let file = session_dir.join(name);
    // Whole or not at all: a program never reads half a file.
    let part = session_dir.join(format!("{name}.part"));
    fs::write(&part, bytes)?;
    fs::rename(&part, &file)?;
    Ok(Some(file))
}

fn utf8(path: &Path) -> io::Result<&str> {
    path.to_str()
        .ok_or_else(|| io::ErrorKind::InvalidData.into())
}
