use readyomu_domain::{BookFormat, BookStatus, sort_key};
use rusqlite::{
    Error as SqlError, OptionalExtension, Row, Transaction, TransactionBehavior, params,
};

use super::{Library, StoreError, found, now, read_tag};

const SELECT: &str = "SELECT books.*, coalesce(positions.progress, 0.0) AS progress
    FROM books LEFT JOIN positions ON positions.book_id = books.id";

/// A book being imported. `id` comes from `new_id`.
#[derive(Debug, Clone)]
pub struct NewBook {
    pub id: String,
    /// SHA-256 of the original file.
    pub file_hash: String,
    pub format: BookFormat,
    pub title: String,
    pub author: Option<String>,
    pub language: Option<String>,
    pub page_count: Option<u32>,
    pub has_cover: bool,
    pub needs_ocr: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Book {
    pub id: String,
    pub file_hash: String,
    pub format: BookFormat,
    pub title: String,
    pub author: Option<String>,
    pub language: Option<String>,
    pub page_count: Option<u32>,
    pub has_cover: bool,
    pub needs_ocr: bool,
    pub status: BookStatus,
    /// From 0 to 1.
    pub progress: f64,
    pub last_opened_at: Option<i64>,
    /// Out of the library, with the annotations kept.
    pub removed: bool,
    pub created_at: i64,
    /// The AI tools show nothing after how far the user has read (T35).
    pub no_spoiler: bool,
}

/// What happened to the added file. The id is the one of the book already stored,
/// which the caller must use instead of the new one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Added {
    New,
    AlreadyThere(String),
    /// It had been removed and came back with its annotations.
    Restored(String),
}

/// What to do with the position, bookmarks, collections, highlights and notes of a
/// removed book.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Annotations {
    Keep,
    Delete,
}

impl Library {
    /// Turns the no-spoiler mode of a book on or off.
    pub fn set_no_spoiler(&self, book_id: &str, on: bool) -> Result<(), StoreError> {
        let sql = "UPDATE books SET no_spoiler = ?2, updated_at = ?3
            WHERE id = ?1 AND removed_at IS NULL";
        found(self.conn().execute(sql, params![book_id, on, now()])?)
    }

    /// The same file (same hash) never becomes two books.
    pub fn add_book(&self, book: &NewBook) -> Result<Added, StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let added = match find_by_hash(&tx, &book.file_hash)? {
            None => {
                insert(&tx, book)?;
                Added::New
            }
            Some((id, true)) => {
                restore(&tx, &id, book)?;
                Added::Restored(id)
            }
            Some((id, false)) => Added::AlreadyThere(id),
        };
        tx.commit()?;
        Ok(added)
    }

    /// Any book, including a removed one.
    pub fn book(&self, id: &str) -> Result<Book, StoreError> {
        let sql = format!("{SELECT} WHERE books.id = ?1");
        Ok(self.conn().query_row(&sql, [id], read)?)
    }

    /// The books in the library, by title.
    pub fn books(&self) -> Result<Vec<Book>, StoreError> {
        let conn = self.conn();
        let sql = format!("{SELECT} WHERE books.removed_at IS NULL ORDER BY title_sort, books.id");
        let mut statement = conn.prepare(&sql)?;
        let books = statement.query_map([], read)?;
        Ok(books.collect::<Result<_, _>>()?)
    }

    pub fn set_status(&self, id: &str, status: BookStatus) -> Result<(), StoreError> {
        found(self.conn().execute(
            "UPDATE books SET status = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, status.tag(), now()],
        )?)
    }

    pub fn mark_opened(&self, id: &str) -> Result<(), StoreError> {
        found(self.conn().execute(
            "UPDATE books SET last_opened_at = ?2, updated_at = ?2 WHERE id = ?1",
            params![id, now()],
        )?)
    }

    /// See `Store::remove_book`, which also deletes the text.
    pub(super) fn remove_book(&self, id: &str, annotations: Annotations) -> Result<(), StoreError> {
        let conn = self.conn();
        found(match annotations {
            Annotations::Keep => conn.execute(
                "UPDATE books SET removed_at = ?2, updated_at = ?2
                 WHERE id = ?1 AND removed_at IS NULL",
                params![id, now()],
            )?,
            // The annotations go along (ON DELETE CASCADE).
            Annotations::Delete => conn.execute("DELETE FROM books WHERE id = ?1", [id])?,
        })
    }
}

/// Id of the book with this file, and whether it was removed.
fn find_by_hash(tx: &Transaction, hash: &str) -> Result<Option<(String, bool)>, StoreError> {
    let sql = "SELECT id, removed_at IS NOT NULL FROM books WHERE file_hash = ?1";
    let row = tx.query_row(sql, [hash], |row| Ok((row.get(0)?, row.get(1)?)));
    Ok(row.optional()?)
}

fn insert(tx: &Transaction, book: &NewBook) -> Result<(), StoreError> {
    tx.execute(
        "INSERT INTO books (id, file_hash, format, title, title_sort, author, author_sort,
            language, page_count, has_cover, needs_ocr, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)",
        params![
            book.id,
            book.file_hash,
            book.format.tag(),
            book.title,
            sort_key(&book.title),
            book.author,
            book.author.as_deref().map(sort_key),
            book.language,
            book.page_count,
            book.has_cover,
            book.needs_ocr,
            now(),
        ],
    )?;
    Ok(())
}

/// Takes from the new import only what came from extracting the file again.
fn restore(tx: &Transaction, id: &str, book: &NewBook) -> Result<(), StoreError> {
    tx.execute(
        "UPDATE books SET removed_at = NULL, page_count = ?2, has_cover = ?3,
            needs_ocr = ?4, updated_at = ?5
         WHERE id = ?1",
        params![id, book.page_count, book.has_cover, book.needs_ocr, now()],
    )?;
    Ok(())
}

fn read(row: &Row) -> Result<Book, SqlError> {
    Ok(Book {
        id: row.get("id")?,
        file_hash: row.get("file_hash")?,
        format: read_tag(row, "format", BookFormat::from_tag)?,
        title: row.get("title")?,
        author: row.get("author")?,
        language: row.get("language")?,
        page_count: row.get("page_count")?,
        has_cover: row.get("has_cover")?,
        needs_ocr: row.get("needs_ocr")?,
        status: read_tag(row, "status", BookStatus::from_tag)?,
        progress: row.get("progress")?,
        last_opened_at: row.get("last_opened_at")?,
        removed: row.get::<_, Option<i64>>("removed_at")?.is_some(),
        created_at: row.get("created_at")?,
        no_spoiler: row.get("no_spoiler")?,
    })
}
