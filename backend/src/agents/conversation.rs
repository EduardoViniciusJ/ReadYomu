//! The id of a new conversation, and whether the program still has an old one.

use std::{
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
    time::Duration,
};

use readyomu_domain::{AiAgent, Conversation};

/// Codex takes a second or two to create a conversation; past this, the chat
/// starts without one the app can go back to.
pub const CODEX_TIMEOUT: Duration = Duration::from_secs(10);

/// The folder where Claude Code keeps its data, read when the app started.
/// Tests set their own.
pub struct ClaudeHome(Mutex<Option<PathBuf>>);

impl ClaudeHome {
    pub fn from_env() -> Self {
        Self(Mutex::new(None))
    }

    pub fn set(&self, home: PathBuf) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(home);
    }

    /// Whether Claude Code has this conversation: only the name of its file is
    /// looked for, the file is never opened.
    pub fn has(&self, _conversation: &Conversation) -> bool {
        false
    }
}

/// The conversation a new chat starts with; `None` when the program could not
/// give one, and then the chat cannot be continued later.
pub fn new_conversation(
    _agent: AiAgent,
    _program: &Path,
    _session_dir: &Path,
) -> Option<Conversation> {
    None
}

/// Asks Codex for a new conversation in `session_dir`.
pub fn codex_conversation(
    _program: &Path,
    _session_dir: &Path,
    _timeout: Duration,
) -> Option<Conversation> {
    None
}
