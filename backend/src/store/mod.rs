//! The user's data in SQLite. `readyomu.db` holds what only the user has, and is
//! backed up; `content.db` holds the text of the books, which can be rebuilt.

mod ai_canvas;
mod ai_chats;
mod ai_edits;
mod ai_messages;
mod ai_undo;
mod book_language;
mod bookmarks;
mod books;
mod canvas;
mod canvas_images;
mod canvas_strokes;
mod citation;
mod collections;
mod color_names;
mod content;
mod error;
mod highlights;
mod memory;
pub mod migrations;
mod notebooks;
mod notes;
mod ocr;
mod pages;
mod passages;
mod pdf_views;
mod positions;
mod reading;
mod search_index;
mod side_places;
mod texts;
mod vocabulary;

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard, OnceLock, PoisonError, atomic::AtomicUsize},
    time::{SystemTime, UNIX_EPOCH},
};

use rusqlite::{Connection, Error as SqlError, Row, types::Type};
use serde::{Serialize, de::DeserializeOwned};

use crate::canvas_images as image_files;

pub use ai_canvas::{AiEdge, NewAiCard};
pub use ai_chats::{AiChat, MAX_AI_CHATS};
pub use ai_edits::{AiEdit, Change};
pub use bookmarks::{Bookmark, NewBookmark};
pub use books::{Added, Annotations, Book, NewBook};
pub use canvas::{CanvasChanges, CanvasCount, CanvasEdge, CanvasNode};
pub use canvas_images::StoredImage;
pub use canvas_strokes::CanvasStroke;
pub use collections::Collection;
pub use color_names::ColorNames;
pub use content::{Content, Segment, TocEntry};
pub use error::StoreError;
pub use highlights::{AiHighlight, Highlight, Passage};
pub use memory::{Memory, SavedMemory, SavedUserMemory};
pub use notes::{Note, NotePoint};
pub use ocr::{Ocr, OcrJob, OcrSource};
pub use pages::PublisherPages;
pub use positions::{Position, SavedPosition};
pub use reading::{BookPace, DayTotal};
pub use search_index::{Lookup, Places, SearchIndex};
pub use texts::Texts;
pub use vocabulary::{NewWord, SaveStatus, Word};

/// Every version of `readyomu.db`, in order. Only add to the end.
const LIBRARY_MIGRATIONS: &[&str] = &[
    include_str!("library_v1.sql"),
    include_str!("library_v2.sql"),
    include_str!("library_v3.sql"),
    include_str!("library_v4.sql"),
    include_str!("library_v5.sql"),
    include_str!("library_v6.sql"),
    include_str!("library_v7.sql"),
    include_str!("library_v8.sql"),
    include_str!("library_v9.sql"),
    include_str!("library_v10.sql"),
    include_str!("library_v11.sql"),
    include_str!("library_v12.sql"),
    include_str!("library_v13.sql"),
    include_str!("library_v14.sql"),
    include_str!("library_v15.sql"),
    include_str!("library_v16.sql"),
    include_str!("library_v17.sql"),
    include_str!("library_v18.sql"),
    include_str!("library_v19.sql"),
    include_str!("library_v20.sql"),
    include_str!("library_v21.sql"),
    include_str!("library_v22.sql"),
    include_str!("library_v23.sql"),
];

/// The databases of the app, opened once. Opening and every call do disk work,
/// so use them only outside the window thread.
pub struct Database {
    dir: PathBuf,
    opened: OnceLock<Result<Store, StoreError>>,
}

impl Database {
    pub fn new(dir: &Path) -> Self {
        Self {
            dir: dir.to_owned(),
            opened: OnceLock::new(),
        }
    }

    /// The data folder, where the library folder also lives.
    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// The open databases, or why they could not be opened.
    pub fn store(&self) -> Result<&Store, &StoreError> {
        let open = || {
            let store = Store::open(&self.dir)?;
            // Before anyone can add a picture that no card shows yet.
            image_files::clean(&store, &self.dir);
            Ok(store)
        };
        self.opened.get_or_init(open).as_ref()
    }
}

#[derive(Debug)]
pub struct Store {
    pub library: Library,
    pub content: Content,
    pub pages: PublisherPages,
    /// The text read from the pages that are pictures.
    pub ocr: Ocr,
    pub search: SearchIndex,
    /// The same text as `content`, for the search in every book.
    pub texts: Texts,
}

impl Store {
    pub fn open(dir: &Path) -> Result<Self, StoreError> {
        fs::create_dir_all(dir)?;
        let content_file = dir.join("content.db");
        Ok(Self {
            library: Library::open(dir)?,
            content: Content::open(&content_file)?,
            // After `content`, which may delete the file and start again.
            texts: Texts::open(&content_file)?,
            pages: PublisherPages::new(dir),
            ocr: Ocr::open(&dir.join("ocr.db"))?,
            search: SearchIndex::open(dir),
        })
    }

    /// Removes a book from the library. Its files are up to the caller.
    /// The text goes first: if the rest fails, it can be extracted again.
    pub fn remove_book(&self, id: &str, annotations: Annotations) -> Result<(), StoreError> {
        self.content.delete(id)?;
        self.ocr.delete(id)?;
        self.pages.forget(id);
        self.library.remove_book(id, annotations)
    }
}

/// `readyomu.db`: books, positions, bookmarks, collections, highlights, notes,
/// canvases, reading time, passages read, chat tabs, the memory of the AI and its edits.
#[derive(Debug)]
pub struct Library {
    conn: Mutex<Connection>,
    /// The arrows the AI drew on the canvases since the app opened.
    ai_arrows: AtomicUsize,
}

impl Library {
    fn open(dir: &Path) -> Result<Self, StoreError> {
        let path = dir.join("readyomu.db");
        let conn = migrations::open(&path, &dir.join("backups"), LIBRARY_MIGRATIONS)?;
        Ok(Self {
            conn: Mutex::new(conn),
            ai_arrows: AtomicUsize::new(0),
        })
    }

    fn conn(&self) -> MutexGuard<'_, Connection> {
        lock(&self.conn)
    }
}

/// A panic while holding the lock is harmless: SQLite undoes the open transaction.
fn lock(conn: &Mutex<Connection>) -> MutexGuard<'_, Connection> {
    conn.lock().unwrap_or_else(PoisonError::into_inner)
}

/// UUID v7: unique, and sorts by creation time.
pub fn new_id() -> String {
    uuid::Uuid::now_v7().to_string()
}

/// UTC milliseconds.
pub(crate) fn now() -> i64 {
    let elapsed = SystemTime::now().duration_since(UNIX_EPOCH);
    elapsed.map_or(0, |time| time.as_millis() as i64)
}

/// For statements that must hit one row.
fn found(rows: usize) -> Result<(), StoreError> {
    if rows == 0 {
        return Err(StoreError::NotFound);
    }
    Ok(())
}

/// Reads a column whose text must be one of the known tags.
fn read_tag<T>(row: &Row, column: &str, parse: fn(&str) -> Option<T>) -> Result<T, SqlError> {
    let text: String = row.get(column)?;
    let index = row.as_ref().column_index(column)?;
    parse(&text).ok_or_else(|| SqlError::InvalidColumnType(index, column.into(), Type::Text))
}

/// Reads a column that holds JSON written by `to_json`.
fn read_json<T: DeserializeOwned>(row: &Row, column: &str) -> Result<T, SqlError> {
    let text: String = row.get(column)?;
    let index = row.as_ref().column_index(column)?;
    serde_json::from_str(&text)
        .map_err(|error| SqlError::FromSqlConversionFailure(index, Type::Text, error.into()))
}

fn to_json<T: Serialize>(value: &T) -> Result<String, StoreError> {
    serde_json::to_string(value).map_err(|_| StoreError::InvalidValue)
}
