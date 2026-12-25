//! The canvas of each book. These commands use the disk, so they run off the main thread.

use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::canvas::{self, CanvasChangesInput, CanvasSummary, CanvasView};
use crate::store::Database;

/// The books that have something on their canvas.
#[tauri::command(async)]
pub fn list_canvases<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
) -> Result<Vec<CanvasSummary>, CommandError> {
    authorize(window.label())?;
    Ok(canvas::list(store(&database)?)?)
}

#[tauri::command(async)]
pub fn get_canvas<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<CanvasView, CommandError> {
    authorize(window.label())?;
    Ok(canvas::get(store(&database)?, &book_id)?)
}

/// Saves what changed since the last time: all of it, or nothing.
#[tauri::command(async)]
pub fn save_canvas<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    changes: CanvasChangesInput,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(canvas::save(store(&database)?, &book_id, changes)?)
}
