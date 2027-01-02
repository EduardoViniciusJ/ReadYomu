//! Connecting the user's own AI program: which ones, where they are, and the
//! command line the app types in the terminal after a click. The login is always
//! the program's own; nothing here ever sees a credential.

mod ask;
mod config;
mod conversation;
mod guide;
mod line;
mod study;
pub mod talk;

use serde::{Deserialize, Serialize};

use crate::DomainError;

pub use ask::ask_line;
pub use config::{ClaudeServer, McpConfig, OpencodeServer, mcp_config};
pub use conversation::{Chat, Conversation, chat_line};
pub use guide::{CLAUDE_GUIDE, CLAUDE_GUIDE_FILE, GUIDE_FILE, assistant_guide};
pub use line::{McpPaths, ProgramRef, Shell, login_line, quote, start_line};
pub use study::{
    DEFAULT_QUIZ_QUESTIONS, MAX_QUIZ_QUESTIONS, SKILL_FILE, SKILL_POLICY_FILE, SKILLS_DIR,
    StudyRequest, StudySkill, skill_file, skill_policy, study_prompt,
};

/// The name of the ReadYomu server in each program's MCP settings.
pub const MCP_SERVER: &str = "readyomu";

/// The ReadYomu tools that only read the user's own data. They are approved when
/// the program starts, by name, because the session folder (and so the program's
/// own "always allow") is new for every book.
pub const READ_TOOLS: [&str; 10] = [
    "get_current_book",
    "get_current_position",
    "read_current_page",
    "get_selection",
    "search_book",
    "read_chapter",
    "list_highlights",
    "list_notes",
    "read_last_session",
    "read_canvas",
];

/// The ReadYomu tools that write, approved the same way: they only create and edit
/// notes and highlights of the open book, and add cards and arrows to its canvas. None of
/// them deletes.
pub const WRITE_TOOLS: [&str; 8] = [
    "create_note",
    "edit_note",
    "create_highlight",
    "highlight_passage",
    "edit_highlight",
    "create_canvas_card",
    "link_canvas_cards",
    "arrange_canvas",
];

/// The ReadYomu tools of the memory, approved the same way. The AI saves short facts;
/// one about the user counts only after the user accepts it in the app. None of them
/// deletes.
pub const MEMORY_TOOLS: [&str; 3] = ["read_memory", "save_book_memory", "save_user_memory"];

/// Longest path to a program, in bytes.
pub const MAX_PROGRAM_PATH: usize = 1024;

/// File names, in the session folder of the book, of the settings that give the
/// program the ReadYomu server.
pub const CLAUDE_CONFIG_FILE: &str = "readyomu-mcp.json";
pub const OPENCODE_CONFIG_FILE: &str = "opencode.json";

/// The AI programs the app can connect. The wire format is the lowercase name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AiAgent {
    Claude,
    Codex,
    Opencode,
}

impl AiAgent {
    /// In the order the list shows them: the main ones first.
    pub const ALL: [Self; 3] = [Self::Claude, Self::Codex, Self::Opencode];

    pub fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "claude" => Ok(Self::Claude),
            "codex" => Ok(Self::Codex),
            "opencode" => Ok(Self::Opencode),
            _ => Err(DomainError::UnsupportedAiAgent),
        }
    }

    /// The wire format, also kept in the database.
    pub const fn tag(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
            Self::Opencode => "opencode",
        }
    }

    /// The command that starts it, as found on the PATH.
    pub const fn program(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
            Self::Opencode => "opencode",
        }
    }

    /// Whether it answers in the chat of the app, where it has only the tools of ReadYomu and
    /// the internet. Without the rest, OpenCode refuses to answer with its free model.
    pub const fn has_chat(self) -> bool {
        match self {
            Self::Claude | Self::Codex => true,
            Self::Opencode => false,
        }
    }

    /// Arguments that make the program say, by its exit code alone, whether it
    /// has a login. `None`: it cannot tell without reading credentials.
    pub const fn login_status_args(self) -> Option<&'static [&'static str]> {
        match self {
            Self::Claude => Some(&["auth", "status"]),
            Self::Codex => Some(&["login", "status"]),
            Self::Opencode => None,
        }
    }

    /// The settings file the program reads from the session folder, if any.
    pub const fn config_file(self) -> Option<&'static str> {
        match self {
            Self::Claude => Some(CLAUDE_CONFIG_FILE),
            Self::Codex => None,
            Self::Opencode => Some(OPENCODE_CONFIG_FILE),
        }
    }
}

/// What a button of the list does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AiAction {
    /// The program's own login.
    Login,
    /// The program, with the ReadYomu server.
    Start,
    /// The same, back in the conversation of a saved tab.
    Continue,
}

impl AiAction {
    pub fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "login" => Ok(Self::Login),
            "start" => Ok(Self::Start),
            "continue" => Ok(Self::Continue),
            _ => Err(DomainError::InvalidValue),
        }
    }
}

/// Whether `path` can be a program the user picked: absolute, of sane length,
/// with nothing that could break the line typed in the terminal. On Windows, it
/// must also end in a program extension. That the file exists is checked apart.
pub fn check_program_path(path: &str, windows: bool) -> Result<(), DomainError> {
    let sane =
        !path.is_empty() && path.len() <= MAX_PROGRAM_PATH && !path.chars().any(char::is_control);
    let fits = if windows {
        windows_absolute(path) && windows_program(path)
    } else {
        path.starts_with('/')
    };
    if sane && fits {
        Ok(())
    } else {
        Err(DomainError::InvalidProgramPath)
    }
}

/// Whether `path` names the program of `agent` itself (`codex.cmd` for
/// Codex), so a picked path never runs some other program.
pub fn check_program_name(agent: AiAgent, path: &str, windows: bool) -> Result<(), DomainError> {
    let own = if windows {
        let name = path.rsplit(['\\', '/']).next().unwrap_or_default();
        name.rsplit_once('.').is_some_and(|(stem, _)| {
            stem.eq_ignore_ascii_case(agent.program()) && windows_program(name)
        })
    } else {
        path.rsplit('/').next() == Some(agent.program())
    };
    if own {
        Ok(())
    } else {
        Err(DomainError::InvalidProgramPath)
    }
}

/// `C:\...` or `C:/...`, or a network path `\\server\...`.
fn windows_absolute(path: &str) -> bool {
    let bytes = path.as_bytes();
    let drive = bytes.len() > 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && matches!(bytes[2], b'\\' | b'/');
    drive || path.starts_with(r"\\")
}

/// The extensions a terminal runs as programs.
fn windows_program(path: &str) -> bool {
    let Some((_, extension)) = path.rsplit_once('.') else {
        return false;
    };
    ["exe", "cmd", "bat", "com"]
        .iter()
        .any(|known| extension.eq_ignore_ascii_case(known))
}

/// What the app remembers about the AI programs.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct AiSettings {
    /// The last one started, shown first.
    pub last: Option<AiAgent>,
    /// Paths the user gave, for programs outside the PATH.
    pub paths: AiPaths,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct AiPaths {
    pub claude: Option<String>,
    pub codex: Option<String>,
    pub opencode: Option<String>,
}

impl AiPaths {
    pub fn get(&self, agent: AiAgent) -> Option<&str> {
        match agent {
            AiAgent::Claude => self.claude.as_deref(),
            AiAgent::Codex => self.codex.as_deref(),
            AiAgent::Opencode => self.opencode.as_deref(),
        }
    }

    pub fn set(&mut self, agent: AiAgent, path: Option<String>) {
        let slot = match agent {
            AiAgent::Claude => &mut self.claude,
            AiAgent::Codex => &mut self.codex,
            AiAgent::Opencode => &mut self.opencode,
        };
        *slot = path;
    }
}

impl AiSettings {
    /// Saved settings, without the paths that are no longer valid (a file
    /// edited by hand may hold anything).
    pub fn checked(mut self, windows: bool) -> Self {
        for agent in AiAgent::ALL {
            let valid = |path: &str| {
                check_program_path(path, windows).is_ok()
                    && check_program_name(agent, path, windows).is_ok()
            };
            if self.paths.get(agent).is_some_and(|path| !valid(path)) {
                self.paths.set(agent, None);
            }
        }
        self
    }
}

#[cfg(test)]
mod tests;
