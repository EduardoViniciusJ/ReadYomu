//! ReadYomu desktop app (Tauri). Commands, storage and engines live here.

pub mod agents;
mod ai_edits;
mod annotations;
mod base64;
mod book_files;
pub mod book_link;
mod bookmarks;
mod canvas;
pub mod canvas_export;
mod canvas_images;
pub mod catalog;
mod citation;
mod collections;
mod current_book;
pub mod dictionary;
pub mod engines;
pub mod import;
pub mod indexer;
mod ipc;
mod library;
pub mod library_search;
pub mod link_scheme;
mod links;
mod mcp_bridge;
mod memory;
pub mod net;
mod notebook;
mod notes_document;
pub mod notes_export;
pub mod notes_folder;
pub mod ocr;
mod pdf_view;
mod places;
mod preferences;
pub mod pty;
mod reading;
mod search;
mod side_place;
mod speech_language;
pub mod store;
pub mod translation;
pub mod update;
pub mod vocabulary_export;
mod voice_genders;
mod whole_file;
mod window;

use std::{path::Path, sync::Arc, thread, time::Instant};

use tauri::{AppHandle, Emitter, Manager, RunEvent, Runtime, webview::PageLoadEvent};

use current_book::CurrentBook;
use mcp_bridge::passage::{PassageRequests, Window};
use mcp_bridge::{Handler, McpBridge};
pub use search::search_book;

/// Registers the commands. Tests pass `tauri::test::mock_builder()`.
pub fn builder<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    // Its own commands stay closed: no `updater:` permission (capabilities/main.json).
    let updater = tauri_plugin_updater::Builder::new().build();
    builder
        // Here, so a link that arrives before the setup has where to wait.
        .manage(book_link::PendingLink::default())
        .plugin(updater)
        .invoke_handler(tauri::generate_handler![
            ipc::get_state,
            ipc::set_ui_language,
            ipc::set_ui_theme,
            ipc::set_reading_settings,
            ipc::set_speech_settings,
            ipc::marker::set_marker_color,
            ipc::speech::get_book_language,
            ipc::speech::set_book_language,
            ipc::speech::get_voice_genders,
            ipc::comfort::set_comfort_settings,
            ipc::citation::get_citation,
            ipc::citation::save_citation,
            ipc::citation::format_citation,
            ipc::interface::set_ui_scale,
            ipc::interface::set_terminal_font_size,
            ipc::interface::restore_preferences,
            ipc::interface::open_data_dir,
            ipc::import_files,
            ipc::search_book,
            ipc::search_library,
            ipc::list_books,
            ipc::open_book,
            ipc::book_link::take_book_link,
            ipc::close_book,
            ipc::remove_book,
            ipc::collections::list_collections,
            ipc::collections::create_collection,
            ipc::collections::rename_collection,
            ipc::collections::delete_collection,
            ipc::collections::set_book_in_collection,
            ipc::list_book_files,
            ipc::read_book_file,
            ipc::read_book_range,
            ipc::read_book_cover,
            ipc::read_book_opening,
            ipc::get_reading_position,
            ipc::save_reading_position,
            ipc::mark_read_until_here,
            ipc::reader::set_reader_selection,
            ipc::reader::place_passage,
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
            ipc::color_names::get_color_names,
            ipc::color_names::set_color_name,
            ipc::annotations::list_notes,
            ipc::annotations::create_note,
            ipc::annotations::edit_note,
            ipc::annotations::delete_note,
            ipc::vocabulary::save_word,
            ipc::vocabulary::list_words,
            ipc::vocabulary::update_word,
            ipc::vocabulary::set_word_learned,
            ipc::vocabulary::delete_word,
            ipc::vocabulary::export_vocabulary,
            ipc::ai_edits::undo_note_edit,
            ipc::ai_edits::undo_highlight_edit,
            ipc::annotations::export_notes_markdown,
            ipc::annotations::export_notes_folder,
            ipc::notebook::get_notebook,
            ipc::notebook::set_notebook,
            ipc::pdf_view::get_pdf_view,
            ipc::pdf_view::set_pdf_view,
            ipc::ocr::start_ocr,
            ipc::ocr::cancel_ocr,
            ipc::ocr::get_ocr_status,
            ipc::ocr::get_ocr_page,
            ipc::ocr::list_ocr,
            ipc::ocr::open_ocr_settings,
            ipc::side_place::get_side_place,
            ipc::side_place::set_side_place,
            ipc::side_place::show_side,
            ipc::canvas::list_canvases,
            ipc::canvas::get_canvas,
            ipc::canvas::save_canvas,
            ipc::canvas::choose_canvas_image,
            ipc::canvas::add_canvas_image,
            ipc::canvas::read_canvas_image,
            ipc::canvas::export_canvas,
            ipc::record_reading,
            ipc::get_reading_stats,
            ipc::set_daily_goal,
            ipc::set_check_updates,
            ipc::updates_enabled,
            ipc::check_update,
            ipc::install_update,
            ipc::terminal::terminal_open,
            ipc::terminal::terminal_write,
            ipc::terminal::terminal_resize,
            ipc::terminal::terminal_close,
            ipc::terminal::dismiss_terminal_notice,
            ipc::agents::ai_agents_status,
            ipc::agents::ai_agent_command,
            ipc::agents::set_ai_agent_path,
            ipc::ai_chats::list_ai_chats,
            ipc::ai_chats::forget_ai_chat,
            ipc::memory::get_memory,
            ipc::memory::approve_user_memory,
            ipc::memory::delete_memory,
            ipc::memory::set_user_memory_enabled,
            ipc::memory::dismiss_memory_notice,
            ipc::translation::translate,
            ipc::translation::list_translators,
            ipc::translation::set_translator,
            ipc::translation::set_translation_hover,
            ipc::translation::set_translation_target,
            ipc::offline_packages::list_offline_packages,
            ipc::offline_packages::download_offline_package,
            ipc::offline_packages::cancel_offline_download,
            ipc::offline_packages::remove_offline_package,
            ipc::dictionary::look_up_word,
            ipc::dictionary::list_dictionaries,
            ipc::dictionary::import_dictionary,
            ipc::dictionary::remove_dictionary,
            ipc::dictionary::set_dictionary_enabled
        ])
}

/// Restores the state saved in `data_dir` and only then opens the main window,
/// which is born with the right theme. Tests pass a temporary folder.
pub fn start<R: Runtime>(app: &AppHandle<R>, data_dir: &Path) -> tauri::Result<()> {
    let file = preferences::PreferencesFile::in_dir(data_dir);
    let saved = file.load();
    app.manage(ipc::Controller::new(&saved, file));
    app.manage(ipc::interface::DataDir(data_dir.to_path_buf()));
    open_database(app, data_dir);
    app.manage(indexer::Indexer::start(app));
    app.manage(import::Importer::start(app, data_dir));
    // The tests bring their own engine.
    if app.try_state::<ocr::Ocr>().is_none() {
        let resources = app.path().resource_dir().unwrap_or_default();
        app.manage(ocr::Ocr::of_app(&import::pdfium_dir(&resources)));
    }
    app.state::<ocr::Ocr>().start(app);
    app.manage(CurrentBook::default());
    app.manage(PassageRequests::default());
    start_mcp_bridge(app, data_dir);
    app.manage(pty::Terminals::default());
    app.manage(agents::McpSidecar::locate());
    app.manage(agents::ProgramSearch::from_env());
    app.manage(agents::ClaudeHome::of_terminal());
    app.manage(ipc::agents::ChatStarts::default());
    app.manage(dictionary::Dictionaries::of_app(data_dir));
    // The tests bring their own.
    if app.try_state::<translation::Translation>().is_none() {
        app.manage(translation::Translation::start(app, data_dir));
    }
    window::open_main(app, saved.ui_theme, saved.ui_scale)
}

/// Closes what the app opened for the outside: the channel of the MCP sidecar.
pub fn stop<R: Runtime>(app: &AppHandle<R>) {
    if let Some(bridge) = app.try_state::<McpBridge>() {
        bridge.stop();
    }
}

/// The app works without the channel: the AI tools then say the app is closed.
fn start_mcp_bridge<R: Runtime>(app: &AppHandle<R>, data_dir: &Path) {
    let runtime = tauri::async_runtime::handle();
    let bridge = McpBridge::start(runtime.inner(), data_dir, mcp_handler(app));
    if let Ok(bridge) = bridge {
        app.manage(bridge);
    }
}

/// The AI changed the notes or the highlights of a book. The payload says which one.
const ANNOTATIONS_EVENT: &str = "annotations-changed";
/// The AI changed the canvas of a book. The payload says which one.
const CANVAS_EVENT: &str = "canvas-changed";
/// The app needs to know where a passage is on the page (`place_passage` answers).
const PASSAGE_EVENT: &str = "passage-wanted";

/// The AI saved something to remember. The payload says in which book it was.
const MEMORY_EVENT: &str = "memory-changed";

/// Runs off the async threads: the tools use the databases. The window hears of a
/// change only after it is saved.
fn mcp_handler<R: Runtime>(app: &AppHandle<R>) -> Handler {
    let app = app.clone();
    Arc::new(move |tool| {
        // Before anything that may take long, such as opening the databases.
        let deadline = Instant::now() + mcp_bridge::passage::WAIT;
        let database = app.state::<store::Database>();
        let store = database.store().map_err(|error| error.code())?;
        let changed = mcp_bridge::writing::changed_book(&tool).map(str::to_owned);
        let drawn = mcp_bridge::canvas::changed_book(&tool).map(str::to_owned);
        let remembers = mcp_bridge::memory::saved_in(&tool).map(str::to_owned);
        let window = Window {
            requests: &app.state::<PassageRequests>(),
            ask: &|passage| {
                let _ = app.emit_to("main", PASSAGE_EVENT, passage);
            },
            deadline,
        };
        let current = app.state::<CurrentBook>();
        let answer = mcp_bridge::tools::answer(store, &current, &window, tool)?;
        let nothing = mcp_bridge::writing::changed_nothing(&answer);
        if let Some(book_id) = changed.filter(|_| !nothing) {
            let change = serde_json::json!({ "bookId": book_id });
            let _ = app.emit_to("main", ANNOTATIONS_EVENT, change);
        }
        if let Some(book_id) = drawn.filter(|_| !nothing) {
            let change = serde_json::json!({ "bookId": book_id });
            let _ = app.emit_to("main", CANVAS_EVENT, change);
        }
        if let Some(book_id) = remembers.filter(|_| mcp_bridge::memory::saved(&answer)) {
            let change = serde_json::json!({ "bookId": book_id });
            let _ = app.emit_to("main", MEMORY_EVENT, change);
        }
        Ok(answer)
    })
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

/// The arguments of the program; what is not text is no link anyway.
fn arguments() -> Vec<String> {
    std::env::args_os()
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect()
}

pub fn run() -> tauri::Result<()> {
    // The first plugin: a second process ends here, before it opens the databases.
    // It hands over its arguments, where a link of an exported note comes.
    let single_instance = tauri_plugin_single_instance::init(|app, args, _| {
        book_link::receive(app, &args);
        window::focus_main(app);
    });
    let plugins = tauri::Builder::default()
        .plugin(single_instance)
        .plugin(tauri_plugin_dialog::init());
    builder(plugins)
        .on_page_load(|webview, page| {
            // A page that starts again knows no terminal of the one before.
            if page.event() == PageLoadEvent::Started
                && let Some(terminals) = webview.try_state::<pty::Terminals>()
            {
                terminals.forget_all();
            }
        })
        .setup(|app| {
            // The link that started the app, before the window exists to ask for it.
            let data_dir = app.path().app_data_dir()?;
            book_link::receive_at_start(app.handle(), &data_dir, &arguments());
            link_scheme::register(app.handle());
            Ok(start(app.handle(), &data_dir)?)
        })
        .build(tauri::generate_context!())?
        .run(|app, event| {
            if let RunEvent::Exit = event {
                // The shells of the terminals and their programs end with the app.
                if let Some(terminals) = app.try_state::<pty::Terminals>() {
                    terminals.close_all();
                }
                stop(app);
            }
        });
    Ok(())
}
