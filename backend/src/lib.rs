//! ReadYomu desktop app (Tauri). Commands, storage and engines live here.

mod ipc;

/// Registers state and commands. Tests pass `tauri::test::mock_builder()`.
pub fn builder<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder
        .manage(ipc::Controller::default())
        .invoke_handler(tauri::generate_handler![
            ipc::get_state,
            ipc::set_ui_language
        ])
}

pub fn run() -> tauri::Result<()> {
    builder(tauri::Builder::default()).run(tauri::generate_context!())
}
