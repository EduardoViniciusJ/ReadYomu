//! Ruler, warm light and reminder to rest.

use readyomu_domain::{AppSnapshot, ComfortSettingsInput};
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, Controller, authorize, emit_state};

/// Replaces the three comfort settings at once.
#[tauri::command(async)]
pub fn set_comfort_settings<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    settings: ComfortSettingsInput,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let settings = settings.try_into()?;
    controller.update(
        |state| state.set_comfort(settings),
        |snapshot| emit_state(&window, snapshot),
    )
}
