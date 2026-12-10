use tauri::{WebviewUrl, WebviewWindowBuilder, test::mock_builder};

#[test]
fn app_builds_with_mock_runtime_and_opens_main_window() {
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    let window = WebviewWindowBuilder::new(&app, "main", WebviewUrl::default()).build();
    assert!(window.is_ok());
}
