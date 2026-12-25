//! The notebook of a book. These commands use the disk, so they run off the main thread.

use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::notebook;
use crate::store::Database;

/// The text of the notebook; empty when nothing was written yet.
#[tauri::command(async)]
pub fn get_notebook<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<String, CommandError> {
    authorize(window.label())?;
    Ok(notebook::read(store(&database)?, &book_id)?)
}

/// Replaces the whole text; an empty one clears the notebook.
#[tauri::command(async)]
pub fn set_notebook<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    body: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(notebook::save(store(&database)?, &book_id, &body)?)
}
