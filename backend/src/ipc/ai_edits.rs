//! Undoing what the AI changed. These commands use the disk, so they run off the main
//! thread.

use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::ai_edits;
use crate::annotations::{HighlightView, NoteView};
use crate::store::Database;

/// `edit_id` is the edit on the screen: if it is no longer the last, nothing changes.
/// Nor if the user changed the same thing since, unless `confirmed`.
#[tauri::command(async)]
pub fn undo_note_edit<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
    edit_id: i64,
    confirmed: bool,
) -> Result<NoteView, CommandError> {
    authorize(window.label())?;
    Ok(ai_edits::undo_note(
        store(&database)?,
        &id,
        edit_id,
        confirmed,
    )?)
}

/// The same for a highlight.
#[tauri::command(async)]
pub fn undo_highlight_edit<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
    edit_id: i64,
    confirmed: bool,
) -> Result<HighlightView, CommandError> {
    authorize(window.label())?;
    Ok(ai_edits::undo_highlight(
        store(&database)?,
        &id,
        edit_id,
        confirmed,
    )?)
}
