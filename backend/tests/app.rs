use tauri::{Manager, test::mock_builder};

#[test]
fn app_builds_with_mock_runtime_and_opens_main_window() {
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    let data_dir = std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join("app");
    readyomu_lib::start(app.handle(), &data_dir).expect("app starts");
    assert!(app.get_webview_window("main").is_some());
}
