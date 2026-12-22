//! "Connect your AI": the list of programs, their own login and their start with
//! the ReadYomu server. Commands of the main window only. The lines returned are
//! typed in the terminal by the window, only after a click.

use readyomu_domain::AppSnapshot;
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, Controller, authorize};
use crate::agents::{AgentStatus, McpSidecar};
use crate::store::Database;

/// Where each program is and whether it has a login. Takes up to a few seconds.
#[tauri::command(async)]
pub fn ai_agents_status<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
) -> Result<Vec<AgentStatus>, CommandError> {
    authorize(window.label())?;
    let _ = controller;
    Err("not_implemented".into())
}

/// The line that runs the program's login (`action` "login") or starts it with
/// the ReadYomu server (`action` "start", which also writes its settings in the
/// session folder of the book and remembers the program).
#[tauri::command(async)]
pub fn ai_agent_command<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    database: State<'_, Database>,
    sidecar: State<'_, McpSidecar>,
    book_id: String,
    agent: String,
    action: String,
) -> Result<String, CommandError> {
    authorize(window.label())?;
    let _ = (controller, database, sidecar, book_id, agent, action);
    Err("not_implemented".into())
}

/// The path of the program, when it is not on the PATH; `null` goes back to it.
#[tauri::command(async)]
pub fn set_ai_agent_path<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    agent: String,
    path: Option<String>,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let _ = (controller, agent, path);
    Err("not_implemented".into())
}
