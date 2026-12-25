//! The embedded terminal: the user's own shell in a pseudo terminal (ConPTY on
//! Windows). The app only carries what the user types and what the shell prints.

mod session;
mod shell;

use std::{
    mem,
    path::Path,
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicU64, Ordering},
    },
    thread,
};

use readyomu_domain::TerminalSize;
use session::Session;
pub use shell::{ask_shell, environment};

/// Why a terminal call failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TerminalError {
    /// The shell could not start, or stopped taking input.
    Unavailable,
    /// No open terminal has this id.
    NotFound,
    /// The book already has `MAX_TERMINALS` open.
    Limit,
}

impl TerminalError {
    /// Stable code the interface translates.
    pub const fn code(self) -> &'static str {
        match self {
            Self::Unavailable => "terminal_unavailable",
            Self::NotFound => "terminal_not_found",
            Self::Limit => "terminal_limit",
        }
    }
}

/// Where the shell's output and its end go: the window, or a test.
pub trait TerminalSink: Send + Sync + 'static {
    fn output(&self, bytes: &[u8]);
    /// The shell ended, with its exit code when there is one.
    fn exit(&self, code: Option<u32>);
}

/// Each terminal is a shell with its programs: enough for a few chats, not for
/// a window gone wrong to fill the computer.
const MAX_TERMINALS: usize = 6;

/// The open terminals, all of the book on the screen.
#[derive(Default)]
pub struct Terminals {
    open: Mutex<Vec<Session>>,
    last_id: AtomicU64,
}

impl Terminals {
    /// Starts the user's shell in `dir`, the folder of a book, and returns the id
    /// of the terminal. The reader shows one book at a time, so the terminals of
    /// any other folder close.
    pub fn open(
        &self,
        dir: &Path,
        size: TerminalSize,
        sink: impl TerminalSink,
    ) -> Result<u64, TerminalError> {
        // Locked until the shell starts: two calls at once cannot pass the limit.
        let mut open = self.lock()?;
        for other in open.extract_if(.., |session| session.dir() != dir) {
            other.close();
        }
        if open.len() >= MAX_TERMINALS {
            return Err(TerminalError::Limit);
        }
        let id = self.last_id.fetch_add(1, Ordering::Relaxed) + 1;
        open.push(Session::start(id, dir, size, Arc::new(sink))?);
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
        let mut open = self.lock()?;
        let at = open.iter().position(|session| session.id() == id);
        let session = open.remove(at.ok_or(TerminalError::NotFound)?);
        drop(open);
        session.close();
        Ok(())
    }

    /// The window loads again and forgot its terminals: none stays behind.
    pub fn forget_all(&self) {
        self.take_all().into_iter().for_each(Session::close);
    }

    /// The app is quitting: ends every shell now, not in the background. All at
    /// once, so quitting waits only for the slowest.
    pub fn close_all(&self) {
        thread::scope(|scope| {
            for session in self.take_all() {
                scope.spawn(move || session.close_now());
            }
        });
    }

    fn take_all(&self) -> Vec<Session> {
        self.lock()
            .map(|mut open| mem::take(&mut *open))
            .unwrap_or_default()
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
        let mut open = self.lock()?;
        match open.iter_mut().find(|session| session.id() == id) {
            Some(session) => action(session),
            None => Err(TerminalError::NotFound),
        }
    }

    fn lock(&self) -> Result<MutexGuard<'_, Vec<Session>>, TerminalError> {
        self.open.lock().map_err(|_| TerminalError::Unavailable)
    }
}

impl Drop for Terminals {
    fn drop(&mut self) {
        self.forget_all();
    }
}
