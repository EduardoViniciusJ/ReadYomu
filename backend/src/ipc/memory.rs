//! What the AI remembers, for the user to see, accept and delete. These commands use
//! the disk, so they run off the main thread.

use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::memory::{self, MemoryView};
use crate::store::Database;

/// The memory of a book and about the user; without a book, only the second.
#[tauri::command(async)]
pub fn get_memory<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: Option<String>,
) -> Result<MemoryView, CommandError> {
    authorize(window.label())?;
    Ok(memory::view(store(&database)?, book_id.as_deref())?)
}

/// From now on the AI gets this fact about the user, in every book. Only ever called
/// from a click.
#[tauri::command(async)]
pub fn approve_user_memory<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let approved = store(&database)?.library.approve_user_memory(&id);
    Ok(approved.map_err(|error| error.code())?)
}

/// Any item: of a book, about the user, or one that waits.
#[tauri::command(async)]
pub fn delete_memory<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let deleted = store(&database)?.library.delete_memory(&id);
    Ok(deleted.map_err(|error| error.code())?)
}

/// Off, the facts about the user stay, but the AI neither gets nor adds them.
#[tauri::command(async)]
pub fn set_user_memory_enabled<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    enabled: bool,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let set = store(&database)?.library.set_user_memory_on(enabled);
    Ok(set.map_err(|error| error.code())?)
}

/// The user read that the AI saves what it remembers.
#[tauri::command(async)]
pub fn dismiss_memory_notice<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let dismissed = store(&database)?.library.dismiss_memory_notice();
    Ok(dismissed.map_err(|error| error.code())?)
}
