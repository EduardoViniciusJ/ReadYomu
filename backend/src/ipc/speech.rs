//! What reading aloud asks about the book and the voices. Both only read.

use std::collections::BTreeMap;

use readyomu_domain::check_book_language;
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::speech_language;
use crate::store::Database;
use crate::voice_genders::{self, Gender};

/// The primary tag of the language of a book (`en`, `pt`), when it can be told.
#[tauri::command(async)]
pub fn get_book_language<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Option<String>, CommandError> {
    authorize(window.label())?;
    Ok(speech_language::book_language(store(&database)?, &book_id)?)
}

/// Keeps the language the user says a book is in; `None` goes back to the one of its
/// text. Answers the language now in use.
#[tauri::command(async)]
pub fn set_book_language<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    language: Option<String>,
) -> Result<Option<String>, CommandError> {
    authorize(window.label())?;
    let language = language.as_deref().map(check_book_language).transpose()?;
    let store = store(&database)?;
    speech_language::choose_book_language(store, &book_id, language)?;
    Ok(speech_language::book_language(store, &book_id)?)
}

/// The voices whose gender the system knows, by name.
#[tauri::command(async)]
pub fn get_voice_genders<R: Runtime>(
    window: WebviewWindow<R>,
) -> Result<BTreeMap<String, Gender>, CommandError> {
    authorize(window.label())?;
    Ok(voice_genders::genders_of(&voice_genders::installed()))
}
