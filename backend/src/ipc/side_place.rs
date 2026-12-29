//! The second side of the split screen. The first two commands use the disk, and the last
//! one looks the book up, so they run off the main thread.

use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::current_book::CurrentBook;
use crate::library::{LocationInput, ReadingPosition, ReadingStep};
use crate::side_place;
use crate::store::Database;

/// Null for a book that was never split.
#[tauri::command(async)]
pub fn get_side_place<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Option<ReadingPosition>, CommandError> {
    authorize(window.label())?;
    Ok(side_place::read(store(&database)?, &book_id)?)
}

/// Only keeps the place: it is neither reading nor what the AI tools see.
#[tauri::command(async)]
pub fn set_side_place<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    position: ReadingStep,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(side_place::save(store(&database)?, &book_id, position)?)
}

/// Tells the AI tools what the side in use shows. Saves nothing.
#[tauri::command(async)]
pub fn show_side<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    current: State<'_, CurrentBook>,
    book_id: String,
    start: LocationInput,
    end: LocationInput,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let span = side_place::span(store(&database)?, &book_id, &start, &end)?;
    current.show(&book_id, span);
    Ok(())
}
