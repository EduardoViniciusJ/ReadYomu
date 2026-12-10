//! ReadYomu desktop app (Tauri). Commands, storage and engines live here.

mod ipc;
mod preferences;
mod window;

use std::path::Path;

use tauri::{AppHandle, Manager, Runtime};

/// Registers the commands. Tests pass `tauri::test::mock_builder()`.
pub fn builder<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.invoke_handler(tauri::generate_handler![
        ipc::get_state,
        ipc::set_ui_language,
        ipc::set_ui_theme
    ])
}

/// Restores the state saved in `data_dir` and only then opens the main window,
/// which is born with the right theme. Tests pass a temporary folder.
pub fn start<R: Runtime>(app: &AppHandle<R>, data_dir: &Path) -> tauri::Result<()> {
    let file = preferences::PreferencesFile::in_dir(data_dir);
    let saved = file.load();
    app.manage(ipc::Controller::new(&saved, file));
    window::open_main(app, saved.ui_theme)
}

pub fn run() -> tauri::Result<()> {
    builder(tauri::Builder::default())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            Ok(start(app.handle(), &data_dir)?)
        })
        .run(tauri::generate_context!())
}
