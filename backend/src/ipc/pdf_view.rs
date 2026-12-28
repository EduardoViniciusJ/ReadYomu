//! How the pages of a PDF are shown. These commands use the disk, so they run off the
//! main thread.

use readyomu_domain::PdfView;
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::pdf_view;
use crate::store::Database;

/// Everything off for a book whose pages were never arranged.
#[tauri::command(async)]
pub fn get_pdf_view<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<PdfView, CommandError> {
    authorize(window.label())?;
    Ok(pdf_view::read(store(&database)?, &book_id)?)
}

/// Replaces the whole arrangement.
#[tauri::command(async)]
pub fn set_pdf_view<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    view: PdfView,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(pdf_view::save(store(&database)?, &book_id, &view)?)
}
