//! The line the app types in the terminal, after a click: the program's own
//! login, or the program with the ReadYomu server. Every path is quoted, so the
//! shell takes it as text and never as a command.

use super::{AiAgent, MCP_SERVER, MEMORY_TOOLS, READ_TOOLS, WRITE_TOOLS};
use crate::DomainError;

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
    /// The session folder of the book.
    pub session: &'a str,
}

/// The plain single quote and the typographic ones: PowerShell ends a quote at any.
const POWERSHELL_QUOTES: [char; 5] = ['\'', '\u{2018}', '\u{2019}', '\u{201A}', '\u{201B}'];

/// The line that runs the program's own login.
pub fn login_line(
    agent: AiAgent,
    program: ProgramRef,
    shell: Shell,
) -> Result<String, DomainError> {
    let args = match agent {
        AiAgent::Claude | AiAgent::Opencode => "auth login",
        AiAgent::Codex => "login",
    };
    Ok(format!("{} {args}", call(agent, program, shell)?))
}

/// The line that starts the program with the ReadYomu server and its tools
/// approved.
pub fn start_line(
    agent: AiAgent,
    program: ProgramRef,
    paths: &McpPaths,
    shell: Shell,
) -> Result<String, DomainError> {
    started(agent, call(agent, program, shell)?, paths, shell)
}

/// `call`, which names the program, with what it needs to reach the server.
pub(super) fn started(
    agent: AiAgent,
    call: String,
    paths: &McpPaths,
    shell: Shell,
) -> Result<String, DomainError> {
    match agent {
        AiAgent::Claude => claude_start(call, paths, shell),
        AiAgent::Codex => codex_start(call, paths, shell),
        AiAgent::Opencode => opencode_start(call, paths, shell),
    }
}

/// `text` as one argument for `shell`, whatever it holds. Control characters
/// are refused: they would end the line typed in the terminal.
pub fn quote(text: &str, shell: Shell) -> Result<String, DomainError> {
    if text.chars().any(char::is_control) {
        return Err(DomainError::UnsupportedPath);
    }
    let mut quoted = String::with_capacity(text.len() + 2);
    quoted.push('\'');
    for c in text.chars() {
        match shell {
            // Doubled, a quote stays text.
            Shell::PowerShell if POWERSHELL_QUOTES.contains(&c) => {
                quoted.push(c);
                quoted.push(c);
            }
            // Close, an escaped quote, open again.
            Shell::Posix if c == '\'' => quoted.push_str(r"'\''"),
            _ => quoted.push(c),
        }
    }
    quoted.push('\'');
    Ok(quoted)
}

/// How the line names the program: by name, or by its path quoted.
pub(super) fn call(
    agent: AiAgent,
    program: ProgramRef,
    shell: Shell,
) -> Result<String, DomainError> {
    match (program, shell) {
        (ProgramRef::OnPath, _) => Ok(agent.program().to_owned()),
        // To PowerShell a quoted path is text until `&` calls it.
        (ProgramRef::At(path), Shell::PowerShell) => Ok(format!("& {}", quote(path, shell)?)),
        (ProgramRef::At(path), Shell::Posix) => quote(path, shell),
    }
}

/// Every ReadYomu tool, all approved by name.
fn approved_tools() -> impl Iterator<Item = &'static str> {
    READ_TOOLS
        .into_iter()
        .chain(WRITE_TOOLS)
        .chain(MEMORY_TOOLS)
}

/// Its settings file as the only MCP servers (the ones the user has for other
/// work stay out), and the tools allowed by name.
fn claude_start(call: String, paths: &McpPaths, shell: Shell) -> Result<String, DomainError> {
    let tools: Vec<String> = approved_tools()
        .map(|tool| format!("mcp__{MCP_SERVER}__{tool}"))
        .collect();
    Ok(format!(
        "{call} --mcp-config {} --strict-mcp-config --allowedTools {}",
        quote(paths.config, shell)?,
        quote(&tools.join(","), shell)?
    ))
}

/// Codex reads the settings of a folder only after the user trusted it, which
/// it records in its global settings: so the server goes on the command line.
fn codex_start(call: String, paths: &McpPaths, shell: Shell) -> Result<String, DomainError> {
    let key = format!("mcp_servers.{MCP_SERVER}");
    let command = format!("{key}.command={}", toml_literal(paths.sidecar)?);
    let args = format!(
        "{key}.args=[{}, {}]",
        toml_literal("--data-dir")?,
        toml_literal(paths.data_dir)?
    );
    let approved: Vec<String> = approved_tools()
        .map(|tool| format!("{tool}={{approval_mode='approve'}}"))
        .collect();
    let tools = format!("{key}.tools={{{}}}", approved.join(", "));
    let mut line = call;
    for setting in [command, args, tools] {
        line.push_str(" -c ");
        line.push_str(&quote(&setting, shell)?);
    }
    Ok(line)
}

/// OpenCode reads `opencode.json` from the folder it starts in, so the line
/// goes back to the session folder first (the user may have left it with `cd`).
/// Its shared background server did not always load the file of a new folder;
/// its own server (`--standalone`) does.
fn opencode_start(call: String, paths: &McpPaths, shell: Shell) -> Result<String, DomainError> {
    let folder = quote(paths.session, shell)?;
    Ok(match shell {
        Shell::PowerShell => format!("Set-Location -LiteralPath {folder}; {call} --standalone"),
        Shell::Posix => format!("cd {folder} && {call} --standalone"),
    })
}

/// A TOML string that keeps every backslash. With an apostrophe it takes the
/// multi-line form, which holds one as it is; three in a row cannot be carried.
fn toml_literal(text: &str) -> Result<String, DomainError> {
    if text.chars().any(char::is_control) || text.contains("'''") {
        return Err(DomainError::UnsupportedPath);
    }
    if text.contains('\'') {
        Ok(format!("'''{text}'''"))
    } else {
        Ok(format!("'{text}'"))
    }
}
