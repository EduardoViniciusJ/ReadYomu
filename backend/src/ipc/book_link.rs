//! The link that opens a book at a highlight or a note.

use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::book_link::{self, LinkedPlace, PendingLink};
use crate::store::Database;

/// The link waiting for the window, once. The window never sends the link itself.
#[tauri::command(async)]
pub fn take_book_link<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    pending: State<'_, PendingLink>,
) -> Result<Option<LinkedPlace>, CommandError> {
    authorize(window.label())?;
    let Some(link) = pending.take() else {
        return Ok(None);
    };
    Ok(Some(book_link::resolve(store(&database)?, &link)?))
}
