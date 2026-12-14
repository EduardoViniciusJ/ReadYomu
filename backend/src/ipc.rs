//! The only door between the interface and the app state.

use std::sync::{Mutex, MutexGuard};

use crate::import::{self, Importer};
use crate::preferences::{Preferences, PreferencesFile};
use crate::search;
use crate::store::Database;
use readyomu_domain::{AppSnapshot, AppState, DomainError, SearchPage, UiLanguage, UiTheme};
use serde::Serialize;
use tauri::{Emitter, Runtime, State, WebviewWindow};

const MAIN_WINDOW: &str = "main";
const STATE_EVENT: &str = "app-state-changed";

/// Error sent to the interface: a stable code, never an internal detail.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct CommandError {
    code: &'static str,
}

impl CommandError {
    const UNAUTHORIZED_WINDOW: Self = Self {
        code: "unauthorized_window",
    };
    const STATE_UNAVAILABLE: Self = Self {
        code: "state_unavailable",
    };
    const PREFERENCES_NOT_SAVED: Self = Self {
        code: "preferences_not_saved",
    };
}

impl From<DomainError> for CommandError {
    fn from(error: DomainError) -> Self {
        Self { code: error.code() }
    }
}

/// Owns the app state. Commands read and change it only through here.
pub struct Controller {
    state: Mutex<AppState>,
    preferences: PreferencesFile,
}

impl Controller {
    pub fn new(saved: &Preferences, preferences: PreferencesFile) -> Self {
        Self {
            state: Mutex::new(AppState::new(saved.ui_language, saved.ui_theme)),
            preferences,
        }
    }

    pub fn snapshot(&self) -> Result<AppSnapshot, CommandError> {
        Ok(self.lock()?.snapshot())
    }

    /// Runs `action`. If it bumped the revision, saves the preferences and calls
    /// `on_change`. A failed save is reported, but the change stays for the session.
    fn update(
        &self,
        action: impl FnOnce(&mut AppState) -> Result<(), DomainError>,
        on_change: impl FnOnce(&AppSnapshot),
    ) -> Result<AppSnapshot, CommandError> {
        // Saving inside the lock keeps the file in the same order as the state.
        let (snapshot, saved) = {
            let mut state = self.lock()?;
            let before = state.revision();
            action(&mut state)?;
            let snapshot = state.snapshot();
            if snapshot.revision == before {
                return Ok(snapshot);
            }
            let saved = self.preferences.save(&Preferences::from(&snapshot));
            (snapshot, saved)
        };
        on_change(&snapshot);
        saved.map_err(|_| CommandError::PREFERENCES_NOT_SAVED)?;
        Ok(snapshot)
    }

    fn lock(&self) -> Result<MutexGuard<'_, AppState>, CommandError> {
        self.state
            .lock()
            .map_err(|_| CommandError::STATE_UNAVAILABLE)
    }
}

/// Second barrier after the capability: only the main window may call commands.
fn authorize(label: &str) -> Result<(), CommandError> {
    if label == MAIN_WINDOW {
        Ok(())
    } else {
        Err(CommandError::UNAUTHORIZED_WINDOW)
    }
}

/// The change is already committed and returned to the caller, so a failed
/// delivery is not an error: the window can query the state again.
fn emit_state<R: Runtime>(window: &WebviewWindow<R>, snapshot: &AppSnapshot) {
    let _ = window.emit_to(MAIN_WINDOW, STATE_EVENT, snapshot);
}

#[tauri::command]
pub fn get_state<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    controller.snapshot()
}

// Commands that save run off the main thread: the disk must not block the window.
#[tauri::command(async)]
pub fn set_ui_language<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    language: String,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let language = UiLanguage::from_tag(&language)?;
    controller.update(
        |state| state.set_ui_language(language),
        |snapshot| emit_state(&window, snapshot),
    )
}

#[tauri::command(async)]
pub fn set_ui_theme<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    theme: String,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let theme = UiTheme::from_tag(&theme)?;
    controller.update(
        |state| state.set_ui_theme(theme),
        |snapshot| emit_state(&window, snapshot),
    )
}

/// Queues files to import and returns one ticket per file. The work goes on in
/// the background and reports through `import-progress` events.
#[tauri::command]
pub fn import_files<R: Runtime>(
    window: WebviewWindow<R>,
    importer: State<'_, Importer>,
    paths: Vec<String>,
) -> Result<Vec<u64>, CommandError> {
    authorize(window.label())?;
    let paths = import::validate_paths(&paths).map_err(|code| CommandError { code })?;
    Ok(importer.enqueue(paths))
}

/// One page of the places where `query` is in the book. `cursor` comes from the
/// previous page; `None` starts from the beginning. Reading the text takes time,
/// so it runs off the main thread.
#[tauri::command(async)]
pub fn search_book<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    query: String,
    cursor: Option<String>,
) -> Result<SearchPage, CommandError> {
    authorize(window.label())?;
    let store = database
        .store()
        .map_err(|error| CommandError { code: error.code() })?;
    search::search_book(store, &book_id, &query, cursor.as_deref())
        .map_err(|code| CommandError { code })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_main_window_is_authorized() {
        assert_eq!(authorize("main"), Ok(()));
        for label in ["", "other", "Main", "main2"] {
            assert_eq!(authorize(label), Err(CommandError::UNAUTHORIZED_WINDOW));
        }
    }

    #[test]
    fn error_codes_sent_to_the_interface_are_stable() {
        let json = |error: CommandError| serde_json::to_value(error).unwrap();
        let code = |code: &str| serde_json::json!({ "code": code });
        assert_eq!(
            json(CommandError::UNAUTHORIZED_WINDOW),
            code("unauthorized_window")
        );
        assert_eq!(
            json(CommandError::STATE_UNAVAILABLE),
            code("state_unavailable")
        );
        assert_eq!(
            json(DomainError::UnsupportedLanguage.into()),
            code("unsupported_language")
        );
        assert_eq!(
            json(CommandError::PREFERENCES_NOT_SAVED),
            code("preferences_not_saved")
        );
        assert_eq!(
            json(DomainError::UnsupportedTheme.into()),
            code("unsupported_theme")
        );
        assert_eq!(
            json(DomainError::RevisionExhausted.into()),
            code("revision_exhausted")
        );
    }
}
