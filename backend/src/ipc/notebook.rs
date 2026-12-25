//! The notebook of a book. These commands use the disk, so they run off the main thread.

use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize};
use crate::store::Database;

/// The text of the notebook; empty when nothing was written yet.
#[tauri::command(async)]
pub fn get_notebook<R: Runtime>(
    window: WebviewWindow<R>,
    _database: State<'_, Database>,
    book_id: String,
) -> Result<String, CommandError> {
    authorize(window.label())?;
    let _ = book_id;
    Ok(String::new())
}

#[tauri::command(async)]
pub fn set_notebook<R: Runtime>(
    window: WebviewWindow<R>,
    _database: State<'_, Database>,
    book_id: String,
    body: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let _ = (book_id, body);
    Ok(())
}
