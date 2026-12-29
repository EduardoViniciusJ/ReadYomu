//! The words the user saves to study. These commands use the disk, so they run off the
//! main thread.

use readyomu_domain::{check_sentence, check_translation, check_word, word_key};
use serde::Serialize;
use tauri::{Runtime, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use super::{CommandError, Controller, authorize, store};
use crate::annotations::{NotePlace, point};
use crate::library::find;
use crate::speech_language::book_language;
use crate::store::{Database, NewWord, SaveStatus, StoreError, Word};
use crate::vocabulary_export;

#[derive(Debug, Serialize)]
pub struct Saved {
    status: SaveStatus,
    word: Word,
}

fn code(error: StoreError) -> CommandError {
    error.code().into()
}

/// The language of the word is the book's, and the one of the translation is the chosen
/// one or, without it, the app's.
/// `replace`: a word already saved takes this sentence and place.
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
pub fn save_word<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    controller: State<'_, Controller>,
    book_id: String,
    word: String,
    sentence: String,
    translation: Option<String>,
    place: NotePlace,
    replace: bool,
) -> Result<Saved, CommandError> {
    authorize(window.label())?;
    let word = check_word(&word)?;
    let sentence = check_sentence(&sentence)?;
    let translation = check_translation(translation.as_deref().unwrap_or_default())?;
    let store = store(&database)?;
    let book = find(store, &book_id)?;
    let point = point(place, &book)?;
    let language = book_language(store, &book.id)?.unwrap_or_default();
    let snapshot = controller.snapshot()?;
    let target = snapshot.translation.target.as_deref();
    let new = NewWord {
        key: &word_key(&word),
        word: &word,
        language: &language,
        translation: &translation,
        to_language: target.unwrap_or(snapshot.ui_language.tag()),
        sentence: &sentence,
        book_id: &book.id,
        book_title: &book.title,
        segment: point.location.segment,
        offset: point.location.offset,
        anchor: &point.anchor,
    };
    let (status, word) = store.library.save_word(&new, replace).map_err(code)?;
    Ok(Saved { status, word })
}

/// Every saved word, the newest first.
#[tauri::command(async)]
pub fn list_words<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
) -> Result<Vec<Word>, CommandError> {
    authorize(window.label())?;
    store(&database)?.library.words().map_err(code)
}

/// Corrects the translation and the sentence of a word.
#[tauri::command(async)]
pub fn update_word<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
    translation: String,
    sentence: String,
) -> Result<Word, CommandError> {
    authorize(window.label())?;
    let translation = check_translation(&translation)?;
    let sentence = check_sentence(&sentence)?;
    let library = &store(&database)?.library;
    let word = library.set_word_text(&id, &translation, &sentence);
    word.map_err(code)
}

#[tauri::command(async)]
pub fn set_word_learned<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
    learned: bool,
) -> Result<Word, CommandError> {
    authorize(window.label())?;
    let library = &store(&database)?.library;
    library.set_word_learned(&id, learned).map_err(code)
}

#[tauri::command(async)]
pub fn delete_word<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    store(&database)?.library.delete_word(&id).map_err(code)
}

/// Asks where to save, then writes the file for Anki. The dialog is the app's own, so
/// the window never chooses a path. `None` when the user gave up.
#[tauri::command(async)]
pub fn export_vocabulary<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    only_new: bool,
) -> Result<Option<usize>, CommandError> {
    authorize(window.label())?;
    let library = &store(&database)?.library;
    let choose = |name: &str| {
        let dialog = window.dialog().file().set_parent(&window);
        let dialog = dialog.set_file_name(name).add_filter("Anki", &["txt"]);
        dialog.blocking_save_file()?.into_path().ok()
    };
    Ok(vocabulary_export::export(library, only_new, choose)?)
}
