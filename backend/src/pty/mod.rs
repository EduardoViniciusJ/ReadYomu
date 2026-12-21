//! The embedded terminal: the user's own shell in a pseudo terminal (ConPTY on
//! Windows). The app only carries what the user types and what the shell prints.

mod session;
mod shell;

use std::{
    path::Path,
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicU64, Ordering},
    },
};

use readyomu_domain::TerminalSize;
use session::Session;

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

/// The open terminal. There is at most one: opening another closes it, so a
/// reloaded window never leaves a shell behind.
#[derive(Default)]
pub struct Terminals {
    current: Mutex<Option<Session>>,
    last_id: AtomicU64,
}

impl Terminals {
    /// Starts the user's shell in `dir` and returns the id of the terminal.
    pub fn open(
        &self,
        dir: &Path,
        size: TerminalSize,
        sink: impl TerminalSink,
    ) -> Result<u64, TerminalError> {
        let id = self.last_id.fetch_add(1, Ordering::Relaxed) + 1;
        let session = Session::start(id, dir, size, Arc::new(sink))?;
        let mut current = match self.lock() {
            Ok(current) => current,
            Err(error) => {
                session.close();
                return Err(error);
            }
        };
        let old = current.replace(session);
        drop(current);
        if let Some(old) = old {
            old.close();
        }
        Ok(id)
    }

    pub fn write(&self, id: u64, bytes: &[u8]) -> Result<(), TerminalError> {
        self.with(id, |session| session.write(bytes))
    }

    pub fn resize(&self, id: u64, size: TerminalSize) -> Result<(), TerminalError> {
        self.with(id, |session| session.resize(size))
    }

    /// Ends the shell and every program running in it.
    pub fn close(&self, id: u64) -> Result<(), TerminalError> {
        let mut current = self.lock()?;
        match current.take_if(|session| session.id() == id) {
            Some(session) => {
                drop(current);
                session.close();
                Ok(())
            }
            None => Err(TerminalError::NotFound),
        }
    }

    /// The app is quitting: ends the shell now, not in the background.
    pub fn close_all(&self) {
        let session = self.lock().ok().and_then(|mut current| current.take());
        if let Some(session) = session {
            session.close_now();
        }
    }

    /// Process id of the shell, for the tests.
    pub fn shell_pid(&self, id: u64) -> Option<u32> {
        self.with(id, |session| Ok(session.pid())).ok().flatten()
    }

    fn with<T>(
        &self,
        id: u64,
        action: impl FnOnce(&mut Session) -> Result<T, TerminalError>,
    ) -> Result<T, TerminalError> {
        let mut current = self.lock()?;
        match current.as_mut().filter(|session| session.id() == id) {
            Some(session) => action(session),
            None => Err(TerminalError::NotFound),
        }
    }

    fn lock(&self) -> Result<MutexGuard<'_, Option<Session>>, TerminalError> {
        self.current.lock().map_err(|_| TerminalError::Unavailable)
    }
}

impl Drop for Terminals {
    fn drop(&mut self) {
        let session = self.current.get_mut().ok().and_then(Option::take);
        if let Some(session) = session {
            session.close();
        }
    }
}
