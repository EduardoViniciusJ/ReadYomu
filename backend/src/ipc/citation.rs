//! A quote of a book with its reference. These commands use the disk.

use readyomu_domain::{BookCitationInput, Citation, CitationStyle, Locator};
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, Controller, authorize, store};
use crate::citation::{self, Draft, Point, PrintedPages};
use crate::store::Database;

/// What to show for the passage from `from` to `to`.
#[tauri::command(async)]
pub fn get_citation<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    from: Point,
    to: Option<Point>,
    printed: Option<PrintedPages>,
) -> Result<Draft, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    Ok(citation::draft(store, &book_id, from, to, printed)?)
}

/// Keeps what the user filled for the book.
#[tauri::command(async)]
pub fn save_citation<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    citation: BookCitationInput,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(citation::save(store(&database)?, &book_id, citation)?)
}

/// The quote with its call and the reference, in the language of the app.
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn format_citation<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    controller: State<'_, Controller>,
    book_id: String,
    citation: BookCitationInput,
    style: CitationStyle,
    quote: String,
    locator: Locator,
) -> Result<Citation, CommandError> {
    authorize(window.label())?;
    let language = controller.snapshot()?.ui_language;
    let store = store(&database)?;
    let done = citation::format(store, &book_id, citation, style, language, &quote, &locator);
    Ok(done?)
}
