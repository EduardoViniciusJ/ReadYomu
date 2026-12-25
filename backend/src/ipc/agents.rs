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
use super::{CommandError, Controller, authorize, emit_state, store};
use crate::agents::{self, AgentStatus, McpSidecar, ProgramSearch};
use crate::library;
use crate::store::Database;

/// The program is neither at the path the user gave nor on the PATH.
const AI_NOT_INSTALLED: &str = "ai_not_installed";
/// The readyomu-mcp program is missing from the installation.
const AI_SIDECAR_MISSING: &str = "ai_sidecar_missing";
/// The settings file or the instructions could not be written in the session folder.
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
    search: State<'_, ProgramSearch>,
) -> Result<Vec<AgentStatus>, CommandError> {
    authorize(window.label())?;
    let settings = controller.snapshot()?.ai;
    Ok(agents::statuses(&settings, &search.get()))
}

/// The line that runs the program's login (`action` "login") or starts it with
/// the ReadYomu server (`action` "start", which also writes its settings and
/// instructions in the session folder of the book and remembers the program).
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn ai_agent_command<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    database: State<'_, Database>,
    sidecar: State<'_, McpSidecar>,
    search: State<'_, ProgramSearch>,
    book_id: String,
    agent: String,
    action: String,
) -> Result<String, CommandError> {
    authorize(window.label())?;
    let agent = AiAgent::from_tag(&agent)?;
    let action = AiAction::from_tag(&action)?;
    let dir = session_dir(&database, &book_id)?;
    let snapshot = controller.snapshot()?;
    let ai = &snapshot.ai;
    let located = agents::locate_in(agent, ai.paths.get(agent), &search.get());
    let located = located.ok_or(AI_NOT_INSTALLED)?;
    // Always the path that was found and checked: by name, PowerShell would
    // take an npm `codex.ps1` before `codex.cmd`, and its default policy blocks it.
    let program = ProgramRef::At(text(&located.path)?);
    if action == AiAction::Login {
        return Ok(login_line(agent, program, SHELL)?);
    }
    let sidecar = sidecar.get().ok_or(AI_SIDECAR_MISSING)?;
    let line = start(agent, program, &dir, &sidecar, database.dir())?;
    let format = library::find(store(&database)?, &book_id)?.format;
    agents::write_guide(&dir, snapshot.ui_language, format).map_err(|_| AI_CONFIG_NOT_SAVED)?;
    remember(&window, &controller, agent);
    Ok(line)
}

/// Remembering the last program is a nicety: when the preferences cannot be
/// saved, the start goes on and the choice lasts until the app closes.
fn remember<R: Runtime>(window: &WebviewWindow<R>, controller: &Controller, agent: AiAgent) {
    let remembered = controller.update(
        |state| state.set_last_ai(agent),
        |snapshot| emit_state(window, snapshot),
    );
    if remembered.is_err() {
        eprintln!("ReadYomu: could not save the last AI program used.");
    }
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
