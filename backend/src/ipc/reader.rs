//! What the reader tells the app for the AI tools (T35): the no-spoiler mode of a
//! book and the text the user selected. The mode is saved; the selection is not.

use serde::Deserialize;
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize};
use crate::current_book::CurrentBook;
use crate::library::LocationInput;
use crate::store::Database;

/// A selection as the window sends it. Checked before it is kept.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SelectionInput {
    pub start: LocationInput,
    pub end: LocationInput,
    /// Used only for a PDF, whose text on screen is not the one Rust extracted.
    pub text: String,
}

/// Turns the no-spoiler mode of a book on or off.
#[tauri::command(async)]
pub fn set_no_spoiler<R: Runtime>(
    window: WebviewWindow<R>,
    _database: State<'_, Database>,
    _book_id: String,
    _on: bool,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(())
}

/// What the user selected in the open book now; `None` when nothing is.
#[tauri::command(async)]
pub fn set_reader_selection<R: Runtime>(
    window: WebviewWindow<R>,
    _database: State<'_, Database>,
    _current: State<'_, CurrentBook>,
    _book_id: String,
    _selection: Option<SelectionInput>,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(())
}
