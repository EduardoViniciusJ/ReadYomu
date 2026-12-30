//! Looking up a word, and the dictionaries of the computer.

use readyomu_dictionary::{WordSenses, choose, word_key};
use readyomu_domain::{AppSnapshot, DomainError, check_language_tag, check_translation_text};
use serde::Serialize;
use tauri::{Manager, Runtime, State, Url, WebviewWindow, async_runtime::spawn_blocking};
use tauri_plugin_dialog::DialogExt;

use super::{CommandError, Controller, authorize, emit_state};
use crate::dictionary::{Dictionaries, Listed, ShelfError};

/// Of the translated sentence, in characters: the rest is not looked at.
const MAX_SENTENCE: usize = 4000;

/// A dictionary in the list of the settings.
#[derive(Debug, Serialize)]
pub struct DictionaryView {
    id: String,
    name: String,
    license: Option<String>,
    /// The site it comes from.
    url: Option<String>,
    from: String,
    to: String,
    words: u32,
    enabled: bool,
    /// It came with the package of the offline translator, not from the user.
    ours: bool,
}

impl DictionaryView {
    fn new(one: Listed, enabled: bool) -> Self {
        Self {
            id: one.id,
            url: one.info.url.as_deref().and_then(site_of),
            name: one.info.name,
            license: one.info.license,
            from: one.info.from,
            to: one.info.to,
            words: one.words,
            enabled,
            ours: one.ours,
        }
    }
}

/// The address without what leads to a word.
fn site_of(url: &str) -> Option<String> {
    let url = Url::parse(url).ok()?;
    Some(format!("{}/", url.origin().ascii_serialization()))
}

/// What the dictionaries that are on say about a word. With the translated sentence, the
/// sense it used is pointed out.
#[tauri::command(async)]
pub fn look_up_word<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    dictionaries: State<'_, Dictionaries>,
    word: String,
    from: String,
    to: String,
    translation: Option<String>,
) -> Result<Vec<WordSenses>, CommandError> {
    authorize(window.label())?;
    let word = check_translation_text(&word)?;
    if word_key(word).is_none() {
        return Err(DomainError::TranslationTextTooLong.into());
    }
    let from = check_language_tag(&from)?;
    let to = check_language_tag(&to)?;
    let off = controller.snapshot()?.dictionaries_off;
    let mut found = dictionaries.look_up(word, from, to, |id| !off.contains(id));
    if let Some(translation) = translation {
        let sentence: String = translation.chars().take(MAX_SENTENCE).collect();
        choose(&mut found, &sentence);
    }
    Ok(found)
}

#[tauri::command(async)]
pub fn list_dictionaries<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    dictionaries: State<'_, Dictionaries>,
) -> Result<Vec<DictionaryView>, CommandError> {
    authorize(window.label())?;
    let off = controller.snapshot()?.dictionaries_off;
    let list = dictionaries.list().into_iter().map(|one| {
        let enabled = !off.contains(&one.id);
        DictionaryView::new(one, enabled)
    });
    Ok(list.collect())
}

/// The user chooses the `.ifo` in the window of the system: the window of the app never
/// says a path. `false` when nothing was chosen.
#[tauri::command]
pub async fn import_dictionary<R: Runtime>(
    window: WebviewWindow<R>,
    from: String,
    to: String,
) -> Result<bool, CommandError> {
    authorize(window.label())?;
    check_language_tag(&from)?;
    check_language_tag(&to)?;
    // A large one takes minutes.
    let import = move || {
        let dialog = window.dialog().file().set_parent(&window);
        let dialog = dialog.add_filter("StarDict (.ifo)", &["ifo"]);
        let Some(chosen) = dialog.blocking_pick_file() else {
            return Ok(false);
        };
        let ifo = chosen.into_path().map_err(|_| ShelfError::Unreadable);
        let imported = ifo.and_then(|ifo| {
            let dictionaries = window.state::<Dictionaries>();
            dictionaries.import(&ifo, &from, &to)
        });
        Ok(imported.map(|_| true).map_err(ShelfError::code)?)
    };
    spawn_blocking(import)
        .await
        .map_err(|_| ShelfError::Disk.code())?
}

#[tauri::command(async)]
pub fn remove_dictionary<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    dictionaries: State<'_, Dictionaries>,
    id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    dictionaries.remove(&id).map_err(ShelfError::code)?;
    controller.update(
        |state| state.set_dictionary_enabled(&id, true),
        |snapshot| emit_state(&window, snapshot),
    )?;
    Ok(())
}

#[tauri::command(async)]
pub fn set_dictionary_enabled<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    dictionaries: State<'_, Dictionaries>,
    id: String,
    enabled: bool,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    if !dictionaries.has(&id) {
        return Err(ShelfError::NotFound.code().into());
    }
    controller.update(
        |state| state.set_dictionary_enabled(&id, enabled),
        |snapshot| emit_state(&window, snapshot),
    )
}
