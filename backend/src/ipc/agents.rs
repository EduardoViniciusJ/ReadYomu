//! "Connect your AI": the list of programs, their own login and their start with
//! the ReadYomu server. Commands of the main window only. The lines returned are
//! typed in the terminal by the window, only after a click.

use std::{
    ffi::OsStr,
    fs,
    path::Path,
    sync::{Mutex, PoisonError},
};

use readyomu_domain::{
    AiAction, AiAgent, AppSnapshot, BookFormat, Chat, DomainError, McpPaths, ProgramRef, Shell,
    StudySkill, UiLanguage, ask_line, chat_line, check_program_path, login_line,
};
use serde::Serialize;
use tauri::{Runtime, State, WebviewWindow};

use super::ai_chats::{AI_CHAT_NOT_FOUND, ChatSummary, chat_error};
use super::terminal::session_dir;
use super::{CommandError, Controller, authorize, emit_state, store};
use crate::agents::{self, AgentStatus, ClaudeHome, Codex, GoOn, McpSidecar, ProgramSearch};
use crate::library;
use crate::store::{AiChat, Database, Library, MAX_AI_CHATS, StoreError};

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

/// One new chat at a time: the place of a tab is checked, its conversation made
/// and the tab saved before the next one is looked at.
#[derive(Default)]
pub struct ChatStarts(Mutex<()>);

/// What a click on the list or on a saved tab gives the window.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentCommand {
    /// To type in the terminal.
    pub line: String,
    /// To start again a chat that is not saved: `line` without what it asked.
    pub again: String,
    /// The saved tab. `None` for a login, and for a chat that started without a
    /// conversation the app can go back to, new or in the place of a lost one.
    pub chat: Option<ChatSummary>,
    /// The program no longer had the conversation of the tab: a new one starts.
    pub fresh: bool,
}

/// The line that runs the program's login (`action` "login"), starts it with the
/// ReadYomu server in a new saved tab ("start"), or takes it back to the
/// conversation of the tab `chat_id` ("continue"). The last two also write its
/// settings and instructions in the session folder of the book and remember the program.
/// `ask` names a study skill the new chat starts with; only "start" takes one.
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn ai_agent_command<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    database: State<'_, Database>,
    sidecar: State<'_, McpSidecar>,
    search: State<'_, ProgramSearch>,
    claude_home: State<'_, ClaudeHome>,
    starts: State<'_, ChatStarts>,
    book_id: String,
    agent: String,
    action: String,
    chat_id: Option<String>,
    ask: Option<String>,
) -> Result<AgentCommand, CommandError> {
    authorize(window.label())?;
    let agent = AiAgent::from_tag(&agent)?;
    let action = AiAction::from_tag(&action)?;
    let ask = ask.as_deref().map(StudySkill::from_tag).transpose()?;
    if (action == AiAction::Continue) != chat_id.is_some()
        || (ask.is_some() && action != AiAction::Start)
    {
        return Err(DomainError::InvalidValue.into());
    }
    let dir = session_dir(&database, &book_id)?;
    let snapshot = controller.snapshot()?;
    let ai = &snapshot.ai;
    let search = search.get();
    let located = agents::locate_in(agent, ai.paths.get(agent), &search);
    let located = located.ok_or(AI_NOT_INSTALLED)?;
    // Always the path that was found and checked: by name, PowerShell would
    // take an npm `codex.ps1` before `codex.cmd`, and its default policy blocks it.
    let program = ProgramRef::At(text(&located.path)?);
    if action == AiAction::Login {
        let line = login_line(agent, program, SHELL)?;
        return Ok(AgentCommand {
            again: line.clone(),
            line,
            chat: None,
            fresh: false,
        });
    }
    let sidecar = sidecar.get().ok_or(AI_SIDECAR_MISSING)?;
    let store = store(&database)?;
    let start = Start {
        agent,
        program,
        path: search.path.as_deref(),
        dir: &dir,
        sidecar: &sidecar,
        data_dir: database.dir(),
        language: snapshot.ui_language,
        format: library::find(store, &book_id)?.format,
        ask,
    };
    let library = &store.library;
    let command = match chat_id {
        Some(id) => {
            let chat = saved_chat(library, &book_id, &id, agent)?;
            match agent {
                AiAgent::Codex => go_on_in_codex(&start, library, &book_id, chat, &located.path)?,
                _ => go_on(&start, chat, &claude_home)?,
            }
        }
        None => {
            let _one = starts.0.lock().unwrap_or_else(PoisonError::into_inner);
            start_new(&start, library, &book_id, &located.path)?
        }
    };
    remember(&window, &controller, agent);
    Ok(command)
}

/// A program about to start with the ReadYomu server.
struct Start<'a> {
    agent: AiAgent,
    program: ProgramRef<'a>,
    /// The PATH of a terminal opened now.
    path: Option<&'a OsStr>,
    /// The session folder of the book.
    dir: &'a Path,
    sidecar: &'a Path,
    data_dir: &'a Path,
    /// For the instructions: what the app speaks and what the book is.
    language: UiLanguage,
    format: BookFormat,
    /// What a new chat asks at once.
    ask: Option<StudySkill>,
}

impl Start<'_> {
    /// `ask` puts the request of the chat on the line.
    fn line(&self, chat: Chat, ask: bool) -> Result<String, CommandError> {
        let config = self.agent.config_file().map(|name| self.dir.join(name));
        let paths = McpPaths {
            sidecar: text(self.sidecar)?,
            data_dir: text(self.data_dir)?,
            config: config.as_deref().map(text).transpose()?.unwrap_or_default(),
            session: text(self.dir)?,
        };
        Ok(match self.ask.filter(|_| ask) {
            Some(skill) => ask_line(self.agent, self.program, &paths, chat, skill, SHELL)?,
            None => chat_line(self.agent, self.program, &paths, chat, SHELL)?,
        })
    }

    fn write_files(&self) -> Result<(), CommandError> {
        fs::create_dir_all(self.dir).map_err(|_| AI_CONFIG_NOT_SAVED)?;
        agents::write_config(self.agent, self.dir, self.sidecar, self.data_dir)
            .map_err(|_| AI_CONFIG_NOT_SAVED)?;
        agents::write_guide(self.dir, self.language, self.format)
            .map_err(|_| AI_CONFIG_NOT_SAVED)?;
        let skills = agents::write_skills(self.dir);
        // Claude Code gets them from the server. The others lose only the skills, unless
        // the chat starts with one.
        if skills.is_err() && self.ask.is_some() && self.agent != AiAgent::Claude {
            return Err(AI_CONFIG_NOT_SAVED.into());
        }
        if skills.is_err() {
            eprintln!("ReadYomu: could not write the study skills of a chat.");
        }
        Ok(())
    }
}

/// The files go first: Codex creates the conversation in the session folder.
fn start_new(
    start: &Start,
    library: &Library,
    book_id: &str,
    program: &Path,
) -> Result<AgentCommand, CommandError> {
    // Before anything runs, so no conversation is made for nothing.
    if library.ai_chats(book_id).map_err(|e| e.code())?.len() >= MAX_AI_CHATS {
        return Err(StoreError::AiChatLimit.code().into());
    }
    start.line(Chat::Untracked, true)?;
    start.write_files()?;
    let conversation = agents::new_conversation(start.agent, program, start.path, start.dir);
    let talk = conversation.as_ref().map_or(Chat::Untracked, Chat::New);
    let (line, again) = (start.line(talk, true)?, start.line(talk, false)?);
    let chat = conversation.map(|conversation| library.add_ai_chat(book_id, &conversation));
    let chat = chat.transpose().map_err(|e| e.code())?;
    Ok(AgentCommand {
        line,
        again,
        chat: chat.map(ChatSummary::from),
        fresh: false,
    })
}

/// Claude Code deletes old conversations, and never saves one without a message:
/// then a new one takes the same id.
fn go_on(
    start: &Start,
    chat: AiChat,
    claude_home: &ClaudeHome,
) -> Result<AgentCommand, CommandError> {
    let talk = &chat.conversation;
    let fresh = start.agent == AiAgent::Claude && !claude_home.has(talk);
    let talk = if fresh {
        Chat::New(talk)
    } else {
        Chat::Resume(talk)
    };
    let line = start.line(talk, false)?;
    start.write_files()?;
    Ok(AgentCommand {
        again: line.clone(),
        line,
        chat: Some(chat.into()),
        fresh,
    })
}

/// The user may have deleted the conversation in Codex, where going back to it
/// would then fail every time: the tab takes a new one.
fn go_on_in_codex(
    start: &Start,
    library: &Library,
    book_id: &str,
    chat: AiChat,
    program: &Path,
) -> Result<AgentCommand, CommandError> {
    // Before anything runs, so no conversation is made for nothing.
    start.line(Chat::Resume(&chat.conversation), false)?;
    start.write_files()?;
    let (chat, fresh) =
        match Codex::of_terminal(program, start.path).go_on(&chat.conversation, start.dir) {
            GoOn::Same => (Some(chat), false),
            GoOn::New(talk) => {
                let moved = library.move_ai_chat(book_id, &chat.id, &talk);
                (Some(moved.map_err(chat_error)?), true)
            }
            // The tab stays, to try again another time.
            GoOn::Lost => (None, true),
        };
    let talk = chat.as_ref().map(|chat| &chat.conversation);
    let line = start.line(talk.map_or(Chat::Untracked, Chat::Resume), false)?;
    Ok(AgentCommand {
        again: line.clone(),
        line,
        chat: chat.map(ChatSummary::from),
        fresh,
    })
}

fn saved_chat(
    library: &Library,
    book_id: &str,
    id: &str,
    agent: AiAgent,
) -> Result<AiChat, CommandError> {
    let chat = library.ai_chat(book_id, id).map_err(chat_error)?;
    if chat.agent != agent {
        return Err(AI_CHAT_NOT_FOUND.into());
    }
    Ok(chat)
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
