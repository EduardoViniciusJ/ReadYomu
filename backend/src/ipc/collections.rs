//! Collections. These commands use the disk, so they run off the main thread.

use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::collections::{self, CollectionView};
use crate::store::Database;

/// By name, each one with the ids of its books.
#[tauri::command(async)]
pub fn list_collections<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
) -> Result<Vec<CollectionView>, CommandError> {
    authorize(window.label())?;
    Ok(collections::list(store(&database)?)?)
}

#[tauri::command(async)]
pub fn create_collection<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    name: String,
) -> Result<CollectionView, CommandError> {
    authorize(window.label())?;
    Ok(collections::create(store(&database)?, &name)?)
}

#[tauri::command(async)]
pub fn rename_collection<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
    name: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(collections::rename(store(&database)?, &id, &name)?)
}

/// The books stay in the library.
#[tauri::command(async)]
pub fn delete_collection<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(collections::delete(store(&database)?, &id)?)
}

#[tauri::command(async)]
pub fn set_book_in_collection<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
    book_id: String,
    included: bool,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    Ok(collections::set_book(store, &id, &book_id, included)?)
}
