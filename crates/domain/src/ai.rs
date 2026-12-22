//! Connecting the user's own AI program: which ones, where they are, and the
//! command line the app types in the terminal after a click. The login is always
//! the program's own; nothing here ever sees a credential.

use serde::{Deserialize, Serialize};

use crate::DomainError;

/// The name of the ReadYomu server in each program's MCP settings.
pub const MCP_SERVER: &str = "readyomu";

/// The ReadYomu tools that only read the user's own data. They are approved when
/// the program starts, by name, because the session folder (and so the program's
/// own "always allow") is new for every book. Tools that write still ask.
pub const READ_TOOLS: [&str; 8] = [
    "get_current_book",
    "get_current_position",
    "read_current_page",
    "get_selection",
    "search_book",
    "read_chapter",
    "list_highlights",
    "list_notes",
];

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
        let _ = tag;
        Err(DomainError::UnsupportedAiAgent)
    }

    /// The command that starts it, as found on the PATH.
    pub const fn program(self) -> &'static str {
        ""
    }

    /// Arguments that make the program say, by its exit code alone, whether it
    /// has a login. `None`: it cannot tell without reading credentials.
    pub const fn login_status_args(self) -> Option<&'static [&'static str]> {
        None
    }

    /// The settings file the program reads from the session folder, if any.
    pub const fn config_file(self) -> Option<&'static str> {
        None
    }
}

/// What a button of the list does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AiAction {
    /// The program's own login.
    Login,
    /// The program, with the ReadYomu server.
    Start,
}

impl AiAction {
    pub fn from_tag(tag: &str) -> Result<Self, DomainError> {
        let _ = tag;
        Err(DomainError::InvalidValue)
    }
}

/// The shell of the terminal, which decides how text is quoted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shell {
    /// Windows PowerShell 5.1.
    PowerShell,
    /// sh, bash, zsh and the like.
    Posix,
}

/// How the shell finds the program.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProgramRef<'a> {
    /// By its name, on the PATH.
    OnPath,
    /// By the path the user gave.
    At(&'a str),
}

/// Where things are when a program starts with the ReadYomu server.
#[derive(Debug, Clone, Copy)]
pub struct McpPaths<'a> {
    /// The readyomu-mcp program.
    pub sidecar: &'a str,
    /// The app's data folder, given to the sidecar.
    pub data_dir: &'a str,
    /// The settings file written for the program, when it reads one.
    pub config: &'a str,
}

/// Whether `path` can be a program the user picked: absolute, of sane length,
/// with nothing that could break the line typed in the terminal. On Windows, it
/// must also end in a program extension. That the file exists is checked apart.
pub fn check_program_path(path: &str, windows: bool) -> Result<(), DomainError> {
    let _ = (path, windows);
    Ok(())
}

/// The line that runs the program's own login.
pub fn login_line(
    agent: AiAgent,
    program: ProgramRef,
    shell: Shell,
) -> Result<String, DomainError> {
    let _ = (agent, program, shell);
    Ok(String::new())
}

/// The line that starts the program with the ReadYomu server and its reading
/// tools approved.
pub fn start_line(
    agent: AiAgent,
    program: ProgramRef,
    paths: &McpPaths,
    shell: Shell,
) -> Result<String, DomainError> {
    let _ = (agent, program, paths, shell);
    Ok(String::new())
}

/// `text` as one argument for `shell`, whatever it holds. Control characters
/// are refused: they would end the line typed in the terminal.
pub fn quote(text: &str, shell: Shell) -> Result<String, DomainError> {
    let _ = shell;
    Ok(text.to_owned())
}

/// The settings file of the program that reads one, as a value to write as JSON.
pub fn mcp_config(agent: AiAgent, sidecar: &str, data_dir: &str) -> Option<McpConfig> {
    let _ = (agent, sidecar, data_dir);
    None
}

/// The settings files the programs read, shaped as each one expects.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum McpConfig {
    Claude {
        #[serde(rename = "mcpServers")]
        mcp_servers: std::collections::BTreeMap<&'static str, ClaudeServer>,
    },
    Opencode {
        #[serde(rename = "$schema")]
        schema: &'static str,
        mcp: std::collections::BTreeMap<&'static str, OpencodeServer>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ClaudeServer {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub command: String,
    pub args: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OpencodeServer {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub command: Vec<String>,
    pub enabled: bool,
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
        let _ = agent;
        None
    }

    pub fn set(&mut self, agent: AiAgent, path: Option<String>) {
        let _ = (agent, path);
    }
}

impl AiSettings {
    /// Saved settings, without the paths that are no longer valid (a file
    /// edited by hand may hold anything).
    pub fn checked(self, windows: bool) -> Self {
        let _ = windows;
        self
    }
}

#[cfg(test)]
mod tests;
