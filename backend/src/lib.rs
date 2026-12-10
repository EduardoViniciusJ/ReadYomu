//! ReadYomu desktop app (Tauri). Commands, storage and engines live here.

/// Registers state and commands. Tests pass `tauri::test::mock_builder()`.
pub fn builder<R: tauri::Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder
}

pub fn run() -> tauri::Result<()> {
    builder(tauri::Builder::default()).run(tauri::generate_context!())
}
