//! The embedded terminal in the reader: commands of the main window only. The
//! app never types anything: every byte written here comes from the user.

use std::{fs, path::PathBuf};

use readyomu_domain::{AppSnapshot, TerminalSize, terminal_input};
use tauri::{
    Runtime, State, WebviewWindow,
    ipc::{Channel, InvokeResponseBody},
};

use super::{CommandError, Controller, authorize, emit_state, store};
use crate::library;
use crate::pty::{TerminalError, TerminalSink, Terminals};
use crate::store::Database;

impl From<TerminalError> for CommandError {
    fn from(error: TerminalError) -> Self {
        Self::from(error.code())
    }
}

/// The window's side of the terminal: the bytes as they come, then the end.
struct WindowSink {
    output: Channel<InvokeResponseBody>,
    exit: Channel<Option<u32>>,
}

impl TerminalSink for WindowSink {
    fn output(&self, bytes: &[u8]) {
        // A window that went away reads nothing; the shell goes on until closed.
        let _ = self.output.send(InvokeResponseBody::Raw(bytes.to_vec()));
    }

    fn exit(&self, code: Option<u32>) {
        let _ = self.exit.send(code);
    }
}

/// Opens the user's shell in the session folder of the book. What the shell
/// prints comes as bytes on `output`; its end, with the exit code, on `exit`.
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn terminal_open<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    terminals: State<'_, Terminals>,
    book_id: String,
    cols: u32,
    rows: u32,
    output: Channel<InvokeResponseBody>,
    exit: Channel<Option<u32>>,
) -> Result<u64, CommandError> {
    authorize(window.label())?;
    let size = TerminalSize::new(cols, rows)?;
    let dir = session_dir(&database, &book_id)?;
    fs::create_dir_all(&dir).map_err(|_| TerminalError::Unavailable)?;
    Ok(terminals.open(&dir, size, WindowSink { output, exit })?)
}

/// The folder of a book in the library where its terminal and its AI work.
pub(super) fn session_dir(
    database: &State<'_, Database>,
    book_id: &str,
) -> Result<PathBuf, CommandError> {
    let book = library::find(store(database)?, book_id)?;
    // The id came from the database: it is safe in a path.
    Ok(database.dir().join("sessions").join(&book.id))
}

/// What the user typed or pasted.
#[tauri::command(async)]
pub fn terminal_write<R: Runtime>(
    window: WebviewWindow<R>,
    terminals: State<'_, Terminals>,
    id: u64,
    data: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let bytes = terminal_input(&data)?;
    Ok(terminals.write(id, bytes)?)
}

#[tauri::command(async)]
pub fn terminal_resize<R: Runtime>(
    window: WebviewWindow<R>,
    terminals: State<'_, Terminals>,
    id: u64,
    cols: u32,
    rows: u32,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let size = TerminalSize::new(cols, rows)?;
    Ok(terminals.resize(id, size)?)
}

/// Ends the shell and every program running in it.
#[tauri::command(async)]
pub fn terminal_close<R: Runtime>(
    window: WebviewWindow<R>,
    terminals: State<'_, Terminals>,
    id: u64,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(terminals.close(id)?)
}

/// The user read the short notice shown the first time the terminal opens.
#[tauri::command(async)]
pub fn dismiss_terminal_notice<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    controller.update(
        |state| state.dismiss_terminal_notice(),
        |snapshot| emit_state(&window, snapshot),
    )
}
