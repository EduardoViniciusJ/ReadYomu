//! One shell in a pseudo terminal, with a thread that reads what it prints and
//! one that waits for its end.

use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

use portable_pty::{ChildKiller, MasterPty, PtySize, native_pty_system};
use readyomu_domain::TerminalSize;

use super::{TerminalError, TerminalSink, shell};

/// Large enough for a screen redrawn at once.
const READ_CHUNK: usize = 64 * 1024;
/// How long quitting waits for the shell to end.
const QUIT_WAIT: Duration = Duration::from_secs(3);

pub(super) struct Session {
    id: u64,
    dir: PathBuf,
    pid: Option<u32>,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    ended: Arc<AtomicBool>,
}

impl Session {
    pub(super) fn start(
        id: u64,
        dir: &Path,
        size: TerminalSize,
        sink: Arc<dyn TerminalSink>,
    ) -> Result<Self, TerminalError> {
        let pair = native_pty_system()
            .openpty(pty_size(size))
            .map_err(unavailable)?;
        let mut child = pair
            .slave
            .spawn_command(shell::command(dir))
            .map_err(unavailable)?;
        // Only the shell holds the other end now, so the reading ends with it.
        drop(pair.slave);
        let master = pair.master;
        let reader = master.try_clone_reader().map_err(unavailable)?;
        let writer = master.take_writer().map_err(unavailable)?;
        let killer = child.clone_killer();
        let pid = child.process_id();
        let ended = Arc::new(AtomicBool::new(false));
        let ended_by_shell = Arc::clone(&ended);
        spawn_reader(reader, Arc::clone(&sink))?;
        thread::Builder::new()
            .name("terminal-wait".into())
            .spawn(move || {
                let code = child.wait().ok().map(|status| status.exit_code());
                ended_by_shell.store(true, Ordering::Release);
                sink.exit(code);
            })
            .map_err(unavailable)?;
        Ok(Self {
            id,
            dir: dir.to_path_buf(),
            pid,
            master,
            writer,
            killer,
            ended,
        })
    }

    pub(super) fn id(&self) -> u64 {
        self.id
    }

    /// Where the shell started: the folder of its book.
    pub(super) fn dir(&self) -> &Path {
        &self.dir
    }

    pub(super) fn pid(&self) -> Option<u32> {
        self.pid
    }

    pub(super) fn write(&mut self, bytes: &[u8]) -> Result<(), TerminalError> {
        self.writer
            .write_all(bytes)
            .and_then(|()| self.writer.flush())
            .map_err(unavailable)
    }

    pub(super) fn resize(&self, size: TerminalSize) -> Result<(), TerminalError> {
        self.master.resize(pty_size(size)).map_err(unavailable)
    }

    /// Ends the shell, then closes the terminal: on Windows that ends every
    /// program attached to it; elsewhere the hangup reaches them.
    pub(super) fn close(self) {
        let Self {
            master,
            writer,
            mut killer,
            ..
        } = self;
        drop(writer);
        let _ = killer.kill();
        // Closing a ConPTY waits for its output to be read, which the reading
        // thread keeps doing; the window does not wait for it.
        let _ = thread::Builder::new()
            .name("terminal-close".into())
            .spawn(move || drop(master));
    }

    /// Like `close`, but returns once the shell is gone (or after a few
    /// seconds): the app is quitting and its threads end with it.
    pub(super) fn close_now(self) {
        let Self {
            master,
            writer,
            mut killer,
            ended,
            ..
        } = self;
        drop(writer);
        let _ = killer.kill();
        drop(master);
        let start = Instant::now();
        while !ended.load(Ordering::Acquire) && start.elapsed() < QUIT_WAIT {
            thread::sleep(Duration::from_millis(10));
        }
    }
}

fn spawn_reader(
    mut reader: Box<dyn Read + Send>,
    sink: Arc<dyn TerminalSink>,
) -> Result<(), TerminalError> {
    thread::Builder::new()
        .name("terminal-read".into())
        .spawn(move || {
            let mut buffer = vec![0; READ_CHUNK];
            while let Ok(read @ 1..) = reader.read(&mut buffer) {
                sink.output(&buffer[..read]);
            }
        })
        .map(drop)
        .map_err(unavailable)
}

/// The reason stays in Rust; the window only learns that the shell is not there.
fn unavailable<E>(_: E) -> TerminalError {
    TerminalError::Unavailable
}

fn pty_size(size: TerminalSize) -> PtySize {
    PtySize {
        rows: size.rows,
        cols: size.cols,
        pixel_width: 0,
        pixel_height: 0,
    }
}
