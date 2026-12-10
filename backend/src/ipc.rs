//! The only door between the interface and the app state.

use std::sync::{Mutex, MutexGuard};

use readyomu_domain::{AppSnapshot, AppState, DomainError, UiLanguage};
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
}

impl From<DomainError> for CommandError {
    fn from(error: DomainError) -> Self {
        Self { code: error.code() }
    }
}

/// Owns the app state. Commands read and change it only through here.
#[derive(Default)]
pub struct Controller(Mutex<AppState>);

impl Controller {
    pub fn snapshot(&self) -> Result<AppSnapshot, CommandError> {
        Ok(self.lock()?.snapshot())
    }

    /// Runs `action` and calls `on_change` only if it bumped the revision.
    fn update(
        &self,
        action: impl FnOnce(&mut AppState) -> Result<(), DomainError>,
        on_change: impl FnOnce(&AppSnapshot),
    ) -> Result<AppSnapshot, CommandError> {
        let (snapshot, changed) = {
            let mut state = self.lock()?;
            let before = state.revision();
            action(&mut state)?;
            (state.snapshot(), state.revision() != before)
        };
        if changed {
            on_change(&snapshot);
        }
        Ok(snapshot)
    }

    fn lock(&self) -> Result<MutexGuard<'_, AppState>, CommandError> {
        self.0.lock().map_err(|_| CommandError::STATE_UNAVAILABLE)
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

#[tauri::command]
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
            json(DomainError::RevisionExhausted.into()),
            code("revision_exhausted")
        );
    }
}
