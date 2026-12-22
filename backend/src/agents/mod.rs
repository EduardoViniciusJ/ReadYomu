//! The user's AI programs: where they are, whether they have a login (by the
//! exit code of the program's own check, never by reading its files) and the
//! settings the app writes so they start with the ReadYomu server.

mod find;
mod login;
mod sidecar;

use std::{
    io,
    path::{Path, PathBuf},
};

use readyomu_domain::{AiAgent, AiSettings};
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

/// Where a program is, and whether the user gave that path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Located {
    pub path: PathBuf,
    pub given: bool,
}

/// The program of `agent`: at the path the user gave, or else on the PATH.
pub fn locate(agent: AiAgent, given: Option<&str>) -> Option<Located> {
    let _ = (agent, given);
    None
}

/// The state of every program, checked at the same time.
pub fn statuses(settings: &AiSettings) -> Vec<AgentStatus> {
    let _ = settings;
    Vec::new()
}

/// Writes, in the session folder, the settings file the program of `agent`
/// reads, if it reads one. Returns its path.
pub fn write_config(
    agent: AiAgent,
    session_dir: &Path,
    sidecar: &Path,
    data_dir: &Path,
) -> io::Result<Option<PathBuf>> {
    let _ = (agent, session_dir, sidecar, data_dir);
    Ok(None)
}
