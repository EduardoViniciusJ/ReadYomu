//! The only door between the interface and the app state.

pub mod agents;
pub mod ai_chats;
pub mod ai_edits;
pub mod annotations;
pub mod book_link;
pub mod canvas;
pub mod citation;
pub mod collections;
pub mod color_names;
pub mod comfort;
pub mod dictionary;
pub mod interface;
pub mod marker;
pub mod memory;
pub mod notebook;
pub mod ocr;
pub mod offline_packages;
pub mod pdf_view;
pub mod reader;
pub mod side_place;
pub mod speech;
pub mod terminal;
pub mod translation;
pub mod vocabulary;

use std::sync::{Mutex, MutexGuard};

use crate::book_files::{self, BookFile};
use crate::bookmarks::{self, BookmarkInput, BookmarkSummary};
use crate::canvas_images;
use crate::current_book::{CurrentBook, Span};
use crate::import::{self, Importer, library_dir};
use crate::indexer::Indexer;
use crate::library::{self, BookSummary, ReadingPosition, ReadingStep};
use crate::library_search::{self, LibraryPage};
use crate::links;
use crate::ocr::Ocr;
use crate::preferences::{Preferences, PreferencesFile};
use crate::reading::{self, ReadingStats};
use crate::search;
use crate::store::{Database, Store, now};
use crate::update::{self, UpdateInfo};
use crate::window;
use readyomu_domain::stats::daily_goal;
use readyomu_domain::{
    AppSnapshot, AppState, DomainError, ReadingSettingsInput, SearchPage, SpeechSettingsInput,
    UiLanguage, UiTheme,
};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewWindow, ipc::Response};

const MAIN_WINDOW: &str = "main";
const STATE_EVENT: &str = "app-state-changed";
const UPDATE_EVENT: &str = "update-progress";

/// Error sent to the interface: a stable code, never an internal detail.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct CommandError {
    code: &'static str,
}

impl CommandError {
    const UNAUTHORIZED_WINDOW: Self = Self {
        code: "unauthorized_window",
    };
    const STATE_UNAVAILABLE: Self = Self {
        code: "state_unavailable",
    };
    const PREFERENCES_NOT_SAVED: Self = Self {
        code: "preferences_not_saved",
    };
}

impl From<DomainError> for CommandError {
    fn from(error: DomainError) -> Self {
        Self { code: error.code() }
    }
}

impl From<&'static str> for CommandError {
    fn from(code: &'static str) -> Self {
        Self { code }
    }
}

/// Owns the app state. Commands read and change it only through here.
pub struct Controller {
    state: Mutex<AppState>,
    preferences: PreferencesFile,
}

impl Controller {
    pub fn new(saved: &Preferences, preferences: PreferencesFile) -> Self {
        // A file edited by hand may hold anything; out of the limits means off.
        let goal = daily_goal(saved.daily_goal_minutes.map(i64::from)).unwrap_or(None);
        Self {
            state: Mutex::new(
                AppState::new(saved.ui_language, saved.ui_theme)
                    .with_reading_settings(saved.reading_settings)
                    .with_daily_goal(goal)
                    .with_terminal_notice_seen(saved.terminal_notice_seen)
                    .with_check_updates(saved.check_updates)
                    .with_speech(saved.speech.clone())
                    .with_comfort(saved.comfort)
                    .with_marker_color(saved.marker_color)
                    .with_ui_scale(saved.ui_scale)
                    .with_terminal_font_size(saved.terminal_font_size)
                    .with_translation(saved.translation.clone())
                    .with_dictionaries_off(saved.dictionaries_off.clone())
                    .with_ai(saved.ai.clone(), cfg!(windows)),
            ),
            preferences,
        }
    }

    pub fn snapshot(&self) -> Result<AppSnapshot, CommandError> {
        Ok(self.lock()?.snapshot())
    }

    /// Runs `action`. If it bumped the revision, saves the preferences and calls
    /// `on_change`. A failed save is reported, but the change stays for the session.
    fn update(
        &self,
        action: impl FnOnce(&mut AppState) -> Result<(), DomainError>,
        on_change: impl FnOnce(&AppSnapshot),
    ) -> Result<AppSnapshot, CommandError> {
        // Saving inside the lock keeps the file in the same order as the state.
        let (snapshot, saved) = {
            let mut state = self.lock()?;
            let before = state.revision();
            action(&mut state)?;
            let snapshot = state.snapshot();
            if snapshot.revision == before {
                return Ok(snapshot);
            }
            let saved = self.preferences.save(&Preferences::from(&snapshot));
            (snapshot, saved)
        };
        on_change(&snapshot);
        saved.map_err(|_| CommandError::PREFERENCES_NOT_SAVED)?;
        Ok(snapshot)
    }

    fn lock(&self) -> Result<MutexGuard<'_, AppState>, CommandError> {
        self.state
            .lock()
            .map_err(|_| CommandError::STATE_UNAVAILABLE)
    }
}

/// Second barrier after the capability: only the main window may call commands.
fn authorize(label: &str) -> Result<(), CommandError> {
    if label == MAIN_WINDOW {
        Ok(())
    } else {
        Err(CommandError::UNAUTHORIZED_WINDOW)
    }
}

/// The open databases, or why they did not open.
fn store<'a>(database: &'a State<'_, Database>) -> Result<&'a Store, CommandError> {
    Ok(database.store().map_err(|error| error.code())?)
}

/// The change is already committed and returned to the caller, so a failed
/// delivery is not an error: the window can query the state again.
fn emit_state<R: Runtime>(window: &WebviewWindow<R>, snapshot: &AppSnapshot) {
    let _ = window.emit_to(MAIN_WINDOW, STATE_EVENT, snapshot);
}

#[tauri::command]
pub fn get_state<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    controller.snapshot()
}

// Commands that save run off the main thread: the disk must not block the window.
#[tauri::command(async)]
pub fn set_ui_language<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    language: String,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let language = UiLanguage::from_tag(&language)?;
    controller.update(
        |state| state.set_ui_language(language),
        |snapshot| emit_state(&window, snapshot),
    )
}

#[tauri::command(async)]
pub fn set_ui_theme<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    theme: String,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let theme = UiTheme::from_tag(&theme)?;
    controller.update(
        |state| state.set_ui_theme(theme),
        |snapshot| {
            window::paint(&window, theme);
            emit_state(&window, snapshot);
        },
    )
}

/// Replaces every reading setting at once.
#[tauri::command(async)]
pub fn set_reading_settings<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    settings: ReadingSettingsInput,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let settings = settings.try_into()?;
    controller.update(
        |state| state.set_reading_settings(settings),
        |snapshot| emit_state(&window, snapshot),
    )
}

/// Replaces the speed and the voices to read aloud.
#[tauri::command(async)]
pub fn set_speech_settings<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    settings: SpeechSettingsInput,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let settings = settings.try_into()?;
    controller.update(
        |state| state.set_speech(settings),
        |snapshot| emit_state(&window, snapshot),
    )
}

/// Queues files to import and returns one ticket per file. The work goes on in
/// the background and reports through `import-progress` events.
#[tauri::command]
pub fn import_files<R: Runtime>(
    window: WebviewWindow<R>,
    importer: State<'_, Importer>,
    paths: Vec<String>,
) -> Result<Vec<u64>, CommandError> {
    authorize(window.label())?;
    let paths = import::validate_paths(&paths)?;
    Ok(importer.enqueue(paths))
}

/// One page of the places where `query` is in the book. `cursor` comes from the
/// previous page; `None` starts from the beginning. Reading the text takes time,
/// so it runs off the main thread.
#[tauri::command(async)]
pub fn search_book<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    query: String,
    cursor: Option<String>,
) -> Result<SearchPage, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    Ok(search::search_book(
        store,
        &book_id,
        &query,
        cursor.as_deref(),
    )?)
}

/// One page of the books that have `query` in their text. Off the main thread, like
/// `search_book`.
#[tauri::command(async)]
pub fn search_library<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    query: String,
    cursor: Option<String>,
) -> Result<LibraryPage, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    Ok(library_search::search(store, &query, cursor.as_deref())?)
}

// The commands below use the disk, so they run off the main thread.

/// The books in the library, by title.
#[tauri::command(async)]
pub fn list_books<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
) -> Result<Vec<BookSummary>, CommandError> {
    authorize(window.label())?;
    Ok(library::list(store(&database)?)?)
}

/// Marks the book as opened now. The reader then asks for its files. Until
/// `close_book`, it is the book the AI tools see.
#[tauri::command(async)]
pub fn open_book<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    current: State<'_, CurrentBook>,
    book_id: String,
) -> Result<BookSummary, CommandError> {
    authorize(window.label())?;
    let book = library::open(store(&database)?, &book_id)?;
    current.open(&book_id);
    Ok(book)
}

/// The reader closed the book: the AI tools no longer see it.
#[tauri::command]
pub fn close_book<R: Runtime>(
    window: WebviewWindow<R>,
    current: State<'_, CurrentBook>,
    book_id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    library::check_id(&book_id)?;
    current.close(&book_id);
    Ok(())
}

/// Deletes the library's copy of the book and, unless `keep_notes`, its notes.
#[tauri::command(async)]
pub fn remove_book<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    indexer: State<'_, Indexer>,
    ocr: State<'_, Ocr>,
    book_id: String,
    keep_notes: bool,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    // Its file cannot go while a page is being read from it.
    let store = store(&database)?;
    let was_read = ocr.let_go(&book_id);
    let library = library_dir(database.dir());
    if let Err(error) = library::remove(store, &library, &book_id, keep_notes) {
        if was_read {
            // It stays, and so does what was asked of it.
            let _ = ocr.enqueue(store, &book_id, None);
            ocr.say(window.app_handle(), store, &book_id);
        }
        return Err(error.into());
    }
    if !keep_notes {
        canvas_images::forget_book(database.dir(), &book_id);
    }
    indexer.wake();
    Ok(())
}

/// The files inside an EPUB; empty for the other formats.
#[tauri::command(async)]
pub fn list_book_files<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Vec<BookFile>, CommandError> {
    authorize(window.label())?;
    Ok(book_files::list(
        store(&database)?,
        &library_dir(database.dir()),
        &book_id,
    )?)
}

/// Raw bytes of one file inside an EPUB, or of a whole TXT when `path` is empty.
#[tauri::command(async)]
pub fn read_book_file<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    path: String,
) -> Result<Response, CommandError> {
    authorize(window.label())?;
    let bytes = book_files::read(
        store(&database)?,
        &library_dir(database.dir()),
        &book_id,
        &path,
    )?;
    Ok(Response::new(bytes))
}

/// Raw bytes `[begin, end)` of a PDF, after the file size in 8 bytes (little-endian).
#[tauri::command(async)]
pub fn read_book_range<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    begin: i64,
    end: i64,
) -> Result<Response, CommandError> {
    authorize(window.label())?;
    let library = library_dir(database.dir());
    let bytes = book_files::read_range(store(&database)?, &library, &book_id, begin, end)?;
    Ok(Response::new(bytes))
}

/// The picture the import kept as the cover: PNG, JPEG, GIF or WebP.
#[tauri::command(async)]
pub fn read_book_cover<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Response, CommandError> {
    authorize(window.label())?;
    let library = library_dir(database.dir());
    let bytes = book_files::read_cover(store(&database)?, &library, &book_id)?;
    Ok(Response::new(bytes))
}

/// How an EPUB or a TXT starts, as plain text, for the cover of one that has none.
#[tauri::command(async)]
pub fn read_book_opening<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Vec<book_files::OpeningText>, CommandError> {
    authorize(window.label())?;
    let library = library_dir(database.dir());
    Ok(book_files::read_opening(
        store(&database)?,
        &library,
        &book_id,
    )?)
}

/// `None` if the reading never started.
#[tauri::command(async)]
pub fn get_reading_position<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Option<ReadingPosition>, CommandError> {
    authorize(window.label())?;
    Ok(library::position(store(&database)?, &book_id)?)
}

#[tauri::command(async)]
/// Also tells the AI tools what the reader shows now.
pub fn save_reading_position<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    current: State<'_, CurrentBook>,
    book_id: String,
    position: ReadingStep,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let shown = library::save_position(store(&database)?, &book_id, position)?;
    let span = Span {
        start: shown.start,
        end: shown.end,
    };
    current.show(&book_id, span);
    Ok(())
}

/// The user says everything up to the saved position was read.
#[tauri::command(async)]
pub fn mark_read_until_here<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(library::mark_read_until_here(store(&database)?, &book_id)?)
}

/// The bookmarks of a book, in reading order.
#[tauri::command(async)]
pub fn list_bookmarks<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Vec<BookmarkSummary>, CommandError> {
    authorize(window.label())?;
    Ok(bookmarks::list(store(&database)?, &book_id)?)
}

#[tauri::command(async)]
pub fn add_bookmark<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    bookmark: BookmarkInput,
) -> Result<BookmarkSummary, CommandError> {
    authorize(window.label())?;
    Ok(bookmarks::add(store(&database)?, &book_id, &bookmark)?)
}

#[tauri::command(async)]
pub fn delete_bookmark<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    bookmark_id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(bookmarks::delete(
        store(&database)?,
        &book_id,
        &bookmark_id,
    )?)
}

/// Opens a web link in the system browser. The window asks the user before.
#[tauri::command(async)]
pub fn open_external_link<R: Runtime>(
    window: WebviewWindow<R>,
    url: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(links::open(&url)?)
}

/// Counts reading time that ends now. The clock is the one of Rust; only the time
/// zone comes from the interface.
#[tauri::command(async)]
pub fn record_reading<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    seconds: i64,
    utc_offset_minutes: i64,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    Ok(reading::record(
        store,
        &book_id,
        seconds,
        utc_offset_minutes,
        now(),
    )?)
}

#[tauri::command(async)]
pub fn get_reading_stats<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    utc_offset_minutes: i64,
) -> Result<ReadingStats, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    Ok(reading::stats(store, utc_offset_minutes, now())?)
}

/// Minutes of reading a day; `None` turns the goal off.
#[tauri::command(async)]
pub fn set_daily_goal<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    minutes: Option<i64>,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    let goal = daily_goal(minutes)?;
    controller.update(
        |state| state.set_daily_goal(goal),
        |snapshot| emit_state(&window, snapshot),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_main_window_is_authorized() {
        assert_eq!(authorize("main"), Ok(()));
        for label in ["", "other", "Main", "main2"] {
            assert_eq!(authorize(label), Err(CommandError::UNAUTHORIZED_WINDOW));
        }
    }

    #[test]
    fn error_codes_sent_to_the_interface_are_stable() {
        let json = |error: CommandError| serde_json::to_value(error).unwrap();
        let code = |code: &str| serde_json::json!({ "code": code });
        assert_eq!(
            json(CommandError::UNAUTHORIZED_WINDOW),
            code("unauthorized_window")
        );
        assert_eq!(
            json(CommandError::STATE_UNAVAILABLE),
            code("state_unavailable")
        );
        assert_eq!(
            json(DomainError::UnsupportedLanguage.into()),
            code("unsupported_language")
        );
        assert_eq!(
            json(CommandError::PREFERENCES_NOT_SAVED),
            code("preferences_not_saved")
        );
        assert_eq!(
            json(DomainError::UnsupportedTheme.into()),
            code("unsupported_theme")
        );
        assert_eq!(
            json(DomainError::RevisionExhausted.into()),
            code("revision_exhausted")
        );
    }
}

/// Turns the check for a new version on or off when the app opens.
#[tauri::command(async)]
pub fn set_check_updates<R: Runtime>(
    window: WebviewWindow<R>,
    controller: State<'_, Controller>,
    enabled: bool,
) -> Result<AppSnapshot, CommandError> {
    authorize(window.label())?;
    controller.update(
        |state| state.set_check_updates(enabled),
        |snapshot| emit_state(&window, snapshot),
    )
}

/// Whether this build can update at all: it carries the author's public key.
#[tauri::command]
pub fn updates_enabled<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
) -> Result<bool, CommandError> {
    authorize(window.label())?;
    Ok(update::is_on(&app))
}

/// The new version, or `null`: none, or updates are off. Only reads `latest.json`.
#[tauri::command]
pub async fn check_update<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
) -> Result<Option<UpdateInfo>, CommandError> {
    authorize(window.label())?;
    let update = update::check(&app).await?;
    Ok(update.as_ref().map(UpdateInfo::from))
}

/// Downloads the new version, checks its signature, installs it and restarts.
/// The download reports through `update-progress` events: a whole percent, or
/// `null` while the size is unknown.
#[tauri::command]
pub async fn install_update<R: Runtime>(
    window: WebviewWindow<R>,
    app: AppHandle<R>,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let update = update::check(&app).await?.ok_or("update_unavailable")?;
    let progress = |percent: Option<u8>| {
        let _ = window.emit_to(MAIN_WINDOW, UPDATE_EVENT, percent);
    };
    Ok(update::install(&app, update, progress).await?)
}
