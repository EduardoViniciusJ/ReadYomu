//! The text of the scanned pages. These commands use the disk, so they run off the main
//! thread.

use readyomu_domain::OcrPage;
use tauri::{Manager, Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::ocr::{Ocr, OcrStatus};
use crate::store::Database;

/// Reads the scanned pages of a book, or goes on after a cancel. With a `language`, reads
/// them in it.
#[tauri::command(async)]
pub fn start_ocr<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    ocr: State<'_, Ocr>,
    book_id: String,
    language: Option<String>,
) -> Result<OcrStatus, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    ocr.enqueue(store, &book_id, language.as_deref())?;
    ocr.say(window.app_handle(), store, &book_id);
    Ok(ocr.status(store, &book_id)?)
}

#[tauri::command(async)]
pub fn cancel_ocr<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    ocr: State<'_, Ocr>,
    book_id: String,
) -> Result<OcrStatus, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    ocr.cancel(store, &book_id)?;
    ocr.say(window.app_handle(), store, &book_id);
    Ok(ocr.status(store, &book_id)?)
}

#[tauri::command(async)]
pub fn get_ocr_status<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    ocr: State<'_, Ocr>,
    book_id: String,
) -> Result<OcrStatus, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    Ok(ocr.status(store, &book_id)?)
}

/// The books being read, the ones that wait and the ones that could not be read, for a
/// window that opens after the events.
#[tauri::command(async)]
pub fn list_ocr<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    ocr: State<'_, Ocr>,
) -> Result<Vec<OcrStatus>, CommandError> {
    authorize(window.label())?;
    Ok(ocr.list(store(&database)?))
}

/// The words of a scanned page, for its text layer.
#[tauri::command(async)]
pub fn get_ocr_page<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    ocr: State<'_, Ocr>,
    book_id: String,
    page: u32,
) -> Result<Option<OcrPage>, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    Ok(ocr.page(store, &book_id, page)?)
}

/// Where the languages of the engine are installed. Takes no argument: the page cannot
/// choose what is opened.
#[tauri::command(async)]
pub fn open_ocr_settings<R: Runtime>(window: WebviewWindow<R>) -> Result<(), CommandError> {
    authorize(window.label())?;
    const FAILED: &str = "ocr_settings_not_opened";
    if !cfg!(windows) {
        return Err(FAILED.into());
    }
    open::that_detached("ms-settings:regionlanguage").map_err(|_| FAILED.into())
}
