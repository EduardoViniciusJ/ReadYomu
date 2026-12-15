//! The user's data in SQLite. `readyomu.db` holds what only the user has, and is
//! backed up; `content.db` holds the text of the books, which can be rebuilt.

mod bookmarks;
mod books;
mod collections;
mod content;
mod error;
pub mod migrations;
mod positions;

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard, OnceLock, PoisonError},
    time::{SystemTime, UNIX_EPOCH},
};

use rusqlite::Connection;

pub use bookmarks::{Bookmark, NewBookmark};
pub use books::{Added, Annotations, Book, NewBook};
pub use collections::Collection;
pub use content::{Content, Segment, TocEntry};
pub use error::StoreError;
pub use positions::{Position, SavedPosition};

/// Every version of `readyomu.db`, in order. Only add to the end.
const LIBRARY_MIGRATIONS: &[&str] = &[include_str!("library_v1.sql")];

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
        self.opened.get_or_init(|| Store::open(&self.dir)).as_ref()
    }
}

#[derive(Debug)]
pub struct Store {
    pub library: Library,
    pub content: Content,
}

impl Store {
    pub fn open(dir: &Path) -> Result<Self, StoreError> {
        fs::create_dir_all(dir)?;
        Ok(Self {
            library: Library::open(dir)?,
            content: Content::open(&dir.join("content.db"))?,
        })
    }

    /// Removes a book from the library. Its files are up to the caller.
    /// The text goes first: if the rest fails, it can be extracted again.
    pub fn remove_book(&self, id: &str, annotations: Annotations) -> Result<(), StoreError> {
        self.content.delete(id)?;
        self.library.remove_book(id, annotations)
    }
}

/// `readyomu.db`: books, positions, bookmarks and collections.
#[derive(Debug)]
pub struct Library(Mutex<Connection>);

impl Library {
    fn open(dir: &Path) -> Result<Self, StoreError> {
        let path = dir.join("readyomu.db");
        let conn = migrations::open(&path, &dir.join("backups"), LIBRARY_MIGRATIONS)?;
        Ok(Self(Mutex::new(conn)))
    }

    fn conn(&self) -> MutexGuard<'_, Connection> {
        lock(&self.0)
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
fn now() -> i64 {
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
