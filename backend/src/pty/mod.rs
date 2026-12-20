//! The embedded terminal: the user's own shell in a pseudo terminal (ConPTY on
//! Windows). The app only carries what the user types and what the shell prints.

use std::path::Path;

use readyomu_domain::TerminalSize;

/// Why a terminal call failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TerminalError {
    /// The shell could not start, or stopped taking input.
    Unavailable,
    /// No open terminal has this id.
    NotFound,
}

impl TerminalError {
    /// Stable code the interface translates.
    pub const fn code(self) -> &'static str {
        match self {
            Self::Unavailable => "terminal_unavailable",
            Self::NotFound => "terminal_not_found",
        }
    }
}

/// Where the shell's output and its end go: the window, or a test.
pub trait TerminalSink: Send + Sync + 'static {
    fn output(&self, bytes: &[u8]);
    /// The shell ended, with its exit code when there is one.
    fn exit(&self, code: Option<u32>);
}

/// The open terminal. There is at most one: opening another closes it.
#[derive(Default)]
pub struct Terminals {}

impl Terminals {
    /// Starts the user's shell in `dir` and returns the id of the terminal.
    pub fn open(
        &self,
        dir: &Path,
        size: TerminalSize,
        sink: impl TerminalSink,
    ) -> Result<u64, TerminalError> {
        let _ = (dir, size, sink);
        Err(TerminalError::Unavailable)
    }

    pub fn write(&self, id: u64, bytes: &[u8]) -> Result<(), TerminalError> {
        let _ = (id, bytes);
        Err(TerminalError::Unavailable)
    }

    pub fn resize(&self, id: u64, size: TerminalSize) -> Result<(), TerminalError> {
        let _ = (id, size);
        Err(TerminalError::Unavailable)
    }

    /// Ends the shell and every program running in it.
    pub fn close(&self, id: u64) -> Result<(), TerminalError> {
        let _ = id;
        Err(TerminalError::Unavailable)
    }

    /// Process id of the shell, for the tests.
    pub fn shell_pid(&self, id: u64) -> Option<u32> {
        let _ = id;
        None
    }
}
