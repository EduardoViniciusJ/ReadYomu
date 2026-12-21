//! ReadYomu desktop app (Tauri). Commands, storage and engines live here.

mod annotations;
mod book_files;
mod bookmarks;
mod collections;
pub mod import;
mod ipc;
mod library;
mod links;
mod preferences;
pub mod pty;
mod reading;
mod search;
pub mod store;
mod window;

use std::{path::Path, thread};

use tauri::{AppHandle, Manager, Runtime};

/// Registers the commands. Tests pass `tauri::test::mock_builder()`.
pub fn builder<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.invoke_handler(tauri::generate_handler![
        ipc::get_state,
        ipc::set_ui_language,
        ipc::set_ui_theme,
        ipc::set_reading_settings,
        ipc::import_files,
        ipc::search_book,
        ipc::list_books,
        ipc::open_book,
        ipc::remove_book,
        ipc::collections::list_collections,
        ipc::collections::create_collection,
        ipc::collections::rename_collection,
        ipc::collections::delete_collection,
        ipc::collections::set_book_in_collection,
        ipc::list_book_files,
        ipc::read_book_file,
        ipc::read_book_range,
        ipc::get_reading_position,
        ipc::save_reading_position,
        ipc::mark_read_until_here,
        ipc::list_bookmarks,
        ipc::add_bookmark,
        ipc::delete_bookmark,
        ipc::open_external_link,
        ipc::annotations::list_highlights,
        ipc::annotations::create_highlight,
        ipc::annotations::set_highlight_color,
        ipc::annotations::set_highlight_note,
        ipc::annotations::move_highlight,
        ipc::annotations::mark_highlight_orphan,
        ipc::annotations::delete_highlight,
        ipc::annotations::list_notes,
        ipc::annotations::create_note,
        ipc::annotations::edit_note,
        ipc::annotations::delete_note,
        ipc::record_reading,
        ipc::get_reading_stats,
        ipc::set_daily_goal,
        ipc::terminal::terminal_open,
        ipc::terminal::terminal_write,
        ipc::terminal::terminal_resize,
        ipc::terminal::terminal_close,
        ipc::terminal::dismiss_terminal_notice
    ])
}

/// Restores the state saved in `data_dir` and only then opens the main window,
/// which is born with the right theme. Tests pass a temporary folder.
pub fn start<R: Runtime>(app: &AppHandle<R>, data_dir: &Path) -> tauri::Result<()> {
    let file = preferences::PreferencesFile::in_dir(data_dir);
    let saved = file.load();
    app.manage(ipc::Controller::new(&saved, file));
    open_database(app, data_dir);
    app.manage(import::Importer::start(app, data_dir));
    app.manage(pty::Terminals::default());
    window::open_main(app, saved.ui_theme)
}

/// Opens the databases in the background, so the window never waits for the disk.
/// If it fails, the app stays open and `Database::store` tells why.
fn open_database<R: Runtime>(app: &AppHandle<R>, data_dir: &Path) {
    app.manage(store::Database::new(data_dir));
    let app = app.clone();
    thread::spawn(move || {
        let _ = app.state::<store::Database>().store();
    });
}

pub fn run() -> tauri::Result<()> {
    // The first plugin: a second process ends here, before it opens the databases.
    let single_instance = tauri_plugin_single_instance::init(|app, _, _| window::focus_main(app));
    let plugins = tauri::Builder::default()
        .plugin(single_instance)
        .plugin(tauri_plugin_dialog::init());
    builder(plugins)
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            Ok(start(app.handle(), &data_dir)?)
        })
        .build(tauri::generate_context!())?
        .run(|app, event| {
            // The shell of the terminal and its programs end with the app.
            if let tauri::RunEvent::Exit = event
                && let Some(terminals) = app.try_state::<pty::Terminals>()
            {
                terminals.close_all();
            }
        });
    Ok(())
}
