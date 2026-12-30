//! Translating a word or a sentence, and who does it.

use readyomu_domain::{
    AppSnapshot, DomainError, TranslatorId, check_language_tag, check_translation_text,
};
use readyomu_translation::{
    Answer, Request, Scope, TextKind, TranslationError, TranslatorState, WordSenses,
};
use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, State, WebviewWindow, async_runtime::spawn_blocking};

use super::{CommandError, Controller, authorize, emit_state};
use crate::{engines::languages_of, translation::Translation};

/// A translation for the window. The senses come in the format of the dictionaries.
#[derive(Debug, Serialize)]
pub struct Translated {
    text: String,
    senses: Option<WordSenses>,
    /// The language asked for or, without one, the detected.
    from: Option<String>,
    to: String,
    translator: TranslatorId,
    /// Who was tried before and failed, in order.
    skipped: Vec<Failed>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pronunciation: Option<String>,
}

#[derive(Debug, Serialize)]
struct Failed {
    translator: TranslatorId,
    code: &'static str,
}

impl From<Answer> for Translated {
    fn from(answer: Answer) -> Self {
        let failed = answer.skipped.iter().map(|skipped| Failed {
            translator: skipped.translator,
            code: skipped.reason.code(),
        });
        Self {
            skipped: failed.collect(),
            text: answer.translation.text,
            senses: answer.translation.senses,
            pronunciation: answer.translation.pronunciation,
            from: answer.from,
            to: answer.to,
            translator: answer.translator,
        }
    }
}

/// A translator in the list of choices.
#[derive(Debug, Serialize)]
pub struct TranslatorInfo {
    id: TranslatorId,
    state: TranslatorState,
    /// The languages to offer.
    from: Vec<&'static str>,
    to: Vec<&'static str>,
    /// Whether it finds out the language of the text by itself.
    detects: bool,
}

/// What the window asked, already checked.
struct Asked {
    text: String,
    from: Option<String>,
    to: String,
    kind: TextKind,
}

/// Translates with the chosen translator, in a thread of its own: the network and the
/// first use of the offline engine take seconds.
#[tauri::command]
pub async fn translate<R: Runtime>(
    window: WebviewWindow<R>,
    text: String,
    from: Option<String>,
    to: String,
    kind: TextKind,
) -> Result<Translated, CommandError> {
    authorize(window.label())?;
    let asked = Asked {
        text: check_translation_text(&text)?.to_owned(),
        from: from
            .map(|tag| check_language_tag(&tag).map(str::to_owned))
            .transpose()?,
        to: check_language_tag(&to)?.to_owned(),
        kind,
    };
    let app = window.app_handle().clone();
    spawn_blocking(move || translate_now(&app, &asked))
        .await
        .map_err(|_| TranslationError::EngineFailed.code())?
}

fn translate_now<R: Runtime>(
    app: &AppHandle<R>,
    asked: &Asked,
) -> Result<Translated, CommandError> {
    let controller = app.state::<Controller>();
    let chosen = controller.snapshot()?.translation.translator;
    let wanted = || {
        let now = controller.snapshot();
        now.is_ok_and(|now| now.translation.translator == chosen)
    };
    let request = Request {
        text: &asked.text,
        from: asked.from.as_deref(),
        to: &asked.to,
        kind: asked.kind,
    };
    let translators = &app.state::<Translation>().translators;
    let answer = translators.translate_while(chosen, Scope::Chosen, &request, wanted);
    Ok(answer.map_err(TranslationError::code)?.into())
}

#[tauri::command(async)]
pub fn list_translators<R: Runtime>(
    window: WebviewWindow<R>,
    translation: State<'_, Translation>,
) -> Result<Vec<TranslatorInfo>, CommandError> {
    authorize(window.label())?;
    let list = translation.translators.iter().map(|translator| {
        let languages = languages_of(translator.id());
        TranslatorInfo {
            id: translator.id(),
            state: translator.state(),
            from: languages.from,
            to: languages.to,
            detects: languages.detects,
        }
    });
    Ok(list.collect())
}

/// `accept_online` says that the user has just read that the text leaves the computer.
/// Without it, the first online choice is refused.
#[tauri::command(async)]
pub fn set_translator<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    translator: TranslatorId,
    accept_online: bool,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    controller.update(
        |state| state.choose_translator(translator, accept_online),
        |snapshot| emit_state(&window, snapshot),
    )
}

/// The language to translate to; `None` follows the one of the menus.
#[tauri::command(async)]
pub fn set_translation_target<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    target: Option<String>,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let offered = |tag: &str| languages_of(TranslatorId::Google).to.contains(&tag);
    if target.as_deref().is_some_and(|tag| !offered(tag)) {
        return Err(DomainError::InvalidLanguageTag.into());
    }
    controller.update(
        |state| state.set_translation_target(target),
        |snapshot| emit_state(&window, snapshot),
    )
}

/// Turns the balloon that opens where the mouse rests on or off.
#[tauri::command(async)]
pub fn set_translation_hover<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    on: bool,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    controller.update(
        |state| state.set_translation_hover(on),
        |snapshot| emit_state(&window, snapshot),
    )
}
