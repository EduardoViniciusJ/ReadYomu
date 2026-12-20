//! The embedded terminal in the reader: commands of the main window only.

use readyomu_domain::AppSnapshot;
use tauri::{
    Runtime, State, WebviewWindow,
    ipc::{Channel, InvokeResponseBody},
};

use super::{CommandError, Controller, authorize, emit_state};
use crate::pty::Terminals;
use crate::store::Database;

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
    let _ = (database, terminals, book_id, cols, rows, output, exit);
    Err(CommandError::from("terminal_unavailable"))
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
    let _ = (terminals, id, data);
    Err(CommandError::from("terminal_unavailable"))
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
    let _ = (terminals, id, cols, rows);
    Err(CommandError::from("terminal_unavailable"))
}

/// Ends the shell and every program running in it.
#[tauri::command(async)]
pub fn terminal_close<R: Runtime>(
    window: WebviewWindow<R>,
    terminals: State<'_, Terminals>,
    id: u64,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let _ = (terminals, id);
    Err(CommandError::from("terminal_unavailable"))
}

/// The user read the short notice shown the first time the terminal opens.
#[tauri::command(async)]
pub fn dismiss_terminal_notice<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let _ = (controller, emit_state::<R>);
    Err(CommandError::from("terminal_unavailable"))
}
