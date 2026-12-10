use readyomu_lib::store::Database;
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

/// Starts the app on a data folder whose library file is `contents`.
fn start_with_library(test: &str, contents: Option<&str>) -> tauri::App<tauri::test::MockRuntime> {
    let dir = std::path::Path::new(env!("CARGO_TARGET_TMPDIR")).join(test);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    if let Some(contents) = contents {
        std::fs::write(dir.join("readyomu.db"), contents).unwrap();
    }
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    readyomu_lib::start(app.handle(), &dir).expect("app starts");
    app
}

#[test]
fn database_is_available_after_the_start() {
    let app = start_with_library("app-database", None);
    let database = app.state::<Database>();
    let store = database.store().expect("database opens");
    assert!(store.library.books().unwrap().is_empty());
}

#[test]
fn window_opens_even_if_the_database_does_not() {
    let garbage = "not a database ".repeat(500);
    let app = start_with_library("app-damaged", Some(&garbage));
    assert!(app.get_webview_window("main").is_some());
    let database = app.state::<Database>();
    let error = database.store().expect_err("database does not open");
    assert_eq!(error.code(), "database_error");
}
