//! Highlights and notes. These commands use the disk, so they run off the main thread.

use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::annotations::{self, HighlightPlace, HighlightView, NotePlace, NoteView};
use crate::store::Database;

/// The highlights of a book, in reading order.
#[tauri::command(async)]
pub fn list_highlights<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Vec<HighlightView>, CommandError> {
    authorize(window.label())?;
    Ok(annotations::highlights(store(&database)?, &book_id)?)
}

#[tauri::command(async)]
pub fn create_highlight<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    place: HighlightPlace,
    color: String,
    note: Option<String>,
) -> Result<HighlightView, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    let note = note.as_deref();
    Ok(annotations::add_highlight(
        store, &book_id, place, &color, note,
    )?)
}

#[tauri::command(async)]
pub fn set_highlight_color<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
    color: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(annotations::set_color(store(&database)?, &id, &color)?)
}

/// `None`, or a note with only spaces, takes the note away.
#[tauri::command(async)]
pub fn set_highlight_note<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
    note: Option<String>,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let note = note.as_deref();
    Ok(annotations::set_note(store(&database)?, &id, note)?)
}

/// Gives the highlight a new place: its text was found again, or the user chose one.
#[tauri::command(async)]
pub fn move_highlight<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
    place: HighlightPlace,
) -> Result<HighlightView, CommandError> {
    authorize(window.label())?;
    Ok(annotations::move_highlight(store(&database)?, &id, place)?)
}

/// Its text was not found in the book. The place, the text and the note stay.
#[tauri::command(async)]
pub fn mark_highlight_orphan<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(annotations::mark_orphan(store(&database)?, &id)?)
}

#[tauri::command(async)]
pub fn delete_highlight<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(annotations::delete_highlight(store(&database)?, &id)?)
}

/// The notes of a book: first those of the whole book, then in reading order.
#[tauri::command(async)]
pub fn list_notes<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Vec<NoteView>, CommandError> {
    authorize(window.label())?;
    Ok(annotations::notes(store(&database)?, &book_id)?)
}

/// Without a place, the note belongs to the whole book.
#[tauri::command(async)]
pub fn create_note<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    place: Option<NotePlace>,
    body: String,
) -> Result<NoteView, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    Ok(annotations::add_note(store, &book_id, place, &body)?)
}

#[tauri::command(async)]
pub fn edit_note<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
    body: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(annotations::edit_note(store(&database)?, &id, &body)?)
}

#[tauri::command(async)]
pub fn delete_note<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(annotations::delete_note(store(&database)?, &id)?)
}
