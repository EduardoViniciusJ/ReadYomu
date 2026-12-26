//! Highlights and notes. These commands use the disk, so they run off the main thread.

use std::fs;

use tauri::{Runtime, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use super::{CommandError, Controller, authorize, store};
use crate::annotations::{self, HighlightPlace, HighlightView, NotePlace, NoteView};
use crate::notes_export;
use crate::notes_folder::{self, FolderExport};
use crate::store::Database;

/// The file was not written: the folder is read-only, the disk is full, and so on.
const NOTES_NOT_SAVED: &str = "notes_not_saved";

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

/// Asks the user where to save the highlights and notes of a book, in Markdown, and
/// saves them there. `false` when the user gave up. The dialog is the app's own, so the
/// window never chooses a path.
#[tauri::command(async)]
pub fn export_notes_markdown<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    controller: State<'_, Controller>,
    book_id: String,
) -> Result<bool, CommandError> {
    authorize(window.label())?;
    let language = controller.snapshot()?.ui_language;
    let export = notes_export::export(store(&database)?, &book_id, language)?;
    let dialog = window.dialog().file().set_parent(&window);
    let dialog = dialog.set_file_name(export.file_name);
    let chosen = dialog.add_filter("Markdown", &["md"]).blocking_save_file();
    let Some(chosen) = chosen else {
        return Ok(false);
    };
    let path = chosen.into_path().map_err(|_| NOTES_NOT_SAVED)?;
    fs::write(path, export.markdown).map_err(|_| NOTES_NOT_SAVED)?;
    Ok(true)
}

/// Asks the user for a folder and writes one Markdown file per book there. `None` when
/// the user gave up. As above, the window never chooses a path.
#[tauri::command(async)]
pub fn export_notes_folder<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    controller: State<'_, Controller>,
    book_ids: Vec<String>,
) -> Result<Option<FolderExport>, CommandError> {
    authorize(window.label())?;
    let language = controller.snapshot()?.ui_language;
    let store = store(&database)?;
    notes_folder::check_books(store, &book_ids)?;
    let dialog = window.dialog().file().set_parent(&window);
    let Some(chosen) = dialog.blocking_pick_folder() else {
        return Ok(None);
    };
    let folder = chosen.into_path().map_err(|_| NOTES_NOT_SAVED)?;
    let done = notes_folder::export_folder(store, &folder, &book_ids, language)?;
    Ok(Some(done))
}
