//! Size of the interface, letter of the terminal, "restore default" and the data folder.

use std::path::PathBuf;

use readyomu_domain::{AppSnapshot, PreferencesSection, TerminalFontSize, UiScale};
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, Controller, authorize, emit_state};
use crate::window;

/// The folder with the user's books, notes and preferences.
pub struct DataDir(pub PathBuf);

#[tauri::command(async)]
pub fn set_ui_scale<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    scale: i64,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let scale = UiScale::try_from(scale)?;
    controller.update(
        |state| state.set_ui_scale(scale),
        |snapshot| {
            window::zoom_to_saved(&window);
            emit_state(&window, snapshot);
        },
    )
}

#[tauri::command(async)]
pub fn set_terminal_font_size<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    size: i64,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let size = TerminalFontSize::try_from(size)?;
    controller.update(
        |state| state.set_terminal_font_size(size),
        |snapshot| emit_state(&window, snapshot),
    )
}

#[tauri::command(async)]
pub fn restore_preferences<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    section: String,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let section = PreferencesSection::from_tag(&section)?;
    controller.update(
        |state| state.restore(section),
        |snapshot| {
            // The window follows the theme and the size that came back.
            window::paint(&window, snapshot.ui_theme);
            window::zoom_to_saved(&window);
            emit_state(&window, snapshot);
        },
    )
}

/// Takes no argument: the page cannot choose what is opened.
#[tauri::command(async)]
pub fn open_data_dir<R: Runtime>(
    window: WebviewWindow<R>,
    data: State<'_, DataDir>,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    const FAILED: &str = "data_folder_not_opened";
    if !data.0.is_dir() {
        return Err(FAILED.into());
    }
    open::that_detached(&data.0).map_err(|_| FAILED.into())
}
