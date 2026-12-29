//! The color the marker paints with.

use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, Controller, authorize, emit_state};
use crate::annotations::parse_color;
use readyomu_domain::AppSnapshot;

/// Keeps the last highlight color used, to start with it next time.
#[tauri::command(async)]
pub fn set_marker_color<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    color: String,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let color = parse_color(&color)?;
    controller.update(
        |state| state.set_marker_color(color),
        |snapshot| emit_state(&window, snapshot),
    )
}
