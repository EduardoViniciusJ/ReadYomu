//! "Connect your AI": the list of programs, their own login and their start with
//! the ReadYomu server. Commands of the main window only. The lines returned are
//! typed in the terminal by the window, only after a click.

use std::{fs, path::Path};

use readyomu_domain::{
    AiAction, AiAgent, AppSnapshot, DomainError, McpPaths, ProgramRef, Shell, check_program_path,
    login_line, start_line,
};
use tauri::{Runtime, State, WebviewWindow};

use super::terminal::session_dir;
use super::{CommandError, Controller, authorize, emit_state};
use crate::agents::{self, AgentStatus, McpSidecar};
use crate::store::Database;

/// The program is neither at the path the user gave nor on the PATH.
const AI_NOT_INSTALLED: &str = "ai_not_installed";
/// The readyomu-mcp program is missing from the installation.
const AI_SIDECAR_MISSING: &str = "ai_sidecar_missing";
/// The settings file could not be written in the session folder.
const AI_CONFIG_NOT_SAVED: &str = "ai_config_not_saved";

/// The shell the terminal opens (`pty::shell`).
const SHELL: Shell = if cfg!(windows) {
    Shell::PowerShell
} else {
    Shell::Posix
};

/// Where each program is and whether it has a login. Takes up to a few seconds.
#[tauri::command(async)]
pub fn ai_agents_status<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
) -> Result<Vec<AgentStatus>, CommandError> {
    authorize(window.label())?;
    let settings = controller.snapshot()?.ai;
    Ok(agents::statuses(&settings))
}

/// The line that runs the program's login (`action` "login") or starts it with
/// the ReadYomu server (`action` "start", which also writes its settings in the
/// session folder of the book and remembers the program).
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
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
    let agent = AiAgent::from_tag(&agent)?;
    let action = AiAction::from_tag(&action)?;
    let dir = session_dir(&database, &book_id)?;
    let ai = controller.snapshot()?.ai;
    let given = ai.paths.get(agent);
    let located = agents::locate(agent, given).ok_or(AI_NOT_INSTALLED)?;
    let program = match given {
        Some(path) if located.given => ProgramRef::At(path),
        _ => ProgramRef::OnPath,
    };
    if action == AiAction::Login {
        return Ok(login_line(agent, program, SHELL)?);
    }
    let sidecar = sidecar.get().ok_or(AI_SIDECAR_MISSING)?;
    let line = start(agent, program, &dir, &sidecar, database.dir())?;
    controller.update(
        |state| state.set_last_ai(agent),
        |snapshot| emit_state(&window, snapshot),
    )?;
    Ok(line)
}

/// The line, then the settings file it names.
fn start(
    agent: AiAgent,
    program: ProgramRef,
    dir: &Path,
    sidecar: &Path,
    data_dir: &Path,
) -> Result<String, CommandError> {
    let config = agent.config_file().map(|name| dir.join(name));
    let paths = McpPaths {
        sidecar: text(sidecar)?,
        data_dir: text(data_dir)?,
        config: config.as_deref().map(text).transpose()?.unwrap_or_default(),
        session: text(dir)?,
    };
    let line = start_line(agent, program, &paths, SHELL)?;
    fs::create_dir_all(dir).map_err(|_| AI_CONFIG_NOT_SAVED)?;
    agents::write_config(agent, dir, sidecar, data_dir).map_err(|_| AI_CONFIG_NOT_SAVED)?;
    Ok(line)
}

fn text(path: &Path) -> Result<&str, CommandError> {
    Ok(path.to_str().ok_or(DomainError::UnsupportedPath)?)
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
    let agent = AiAgent::from_tag(&agent)?;
    if let Some(path) = &path {
        check_program_path(path, cfg!(windows))?;
        if !Path::new(path).is_file() {
            return Err(DomainError::InvalidProgramPath.into());
        }
    }
    controller.update(
        |state| state.set_ai_path(agent, path, cfg!(windows)),
        |snapshot| emit_state(&window, snapshot),
    )
}
