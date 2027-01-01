//! `ocr.db`: the text read from the pages that are pictures, and where each word is.
//! It can be built again by reading the pages again.

use std::{
    collections::HashMap,
    path::Path,
    sync::{Mutex, MutexGuard},
};

use readyomu_domain::OcrPage;
use rusqlite::{Connection, OptionalExtension, params};

use super::{StoreError, content::open_rebuildable, lock, read_json, to_json};

const SCHEMA: &str = include_str!("ocr.sql");
/// A file of any other version is deleted and built again.
const VERSION: usize = 2;

/// Who read a page. Another engine or another language reads it again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OcrSource {
    pub engine: String,
    pub language: String,
}

/// What the user wants of the scanned pages of a book.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OcrJob {
    /// Of the engine. Empty while nobody knows which one reads the book.
    pub language: String,
    /// The user cancelled: it does not go on by itself.
    pub stopped: bool,
    /// What the user said of the language of the book when they asked for this.
    pub choice: Option<String>,
}

#[derive(Debug)]
pub struct Ocr(Mutex<Connection>);

impl Ocr {
    /// A damaged file starts empty. If not even that is possible, what is read lasts until
    /// the app closes: the library opens anyway.
    pub(super) fn open(path: &Path) -> Result<Self, StoreError> {
        let conn = open_rebuildable(path, SCHEMA, VERSION).or_else(|_| in_memory())?;
        Ok(Self(Mutex::new(conn)))
    }

    /// Saves a page, in the place of what it had.
    pub fn save(
        &self,
        book_id: &str,
        segment: u32,
        source: &OcrSource,
        page: &OcrPage,
    ) -> Result<(), StoreError> {
        self.conn().execute(
            "INSERT OR REPLACE INTO ocr_pages (book_id, segment, engine, language, page)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                book_id,
                segment,
                source.engine,
                source.language,
                to_json(page)?
            ],
        )?;
        Ok(())
    }

    /// `None` if the page was not read.
    pub fn page(&self, book_id: &str, segment: u32) -> Result<Option<OcrPage>, StoreError> {
        let sql = "SELECT page FROM ocr_pages WHERE book_id = ?1 AND segment = ?2";
        let conn = self.conn();
        let page = conn.query_row(sql, params![book_id, segment], |row| read_json(row, "page"));
        Ok(page.optional()?)
    }

    /// The pages read, and who read each.
    pub fn sources(&self, book_id: &str) -> Result<HashMap<u32, OcrSource>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT segment, engine, language FROM ocr_pages WHERE book_id = ?1";
        let mut statement = conn.prepare(sql)?;
        let sources = statement.query_map([book_id], |row| {
            let (engine, language) = (row.get(1)?, row.get(2)?);
            Ok((row.get(0)?, OcrSource { engine, language }))
        })?;
        Ok(sources.collect::<Result<_, _>>()?)
    }

    pub fn job(&self, book_id: &str) -> Result<Option<OcrJob>, StoreError> {
        let sql = "SELECT language, stopped, choice FROM ocr_books WHERE book_id = ?1";
        let job = self.conn().query_row(sql, [book_id], |row| {
            Ok(OcrJob {
                language: row.get(0)?,
                stopped: row.get(1)?,
                choice: row.get(2)?,
            })
        });
        Ok(job.optional()?)
    }

    pub fn set_job(&self, book_id: &str, job: &OcrJob) -> Result<(), StoreError> {
        self.conn().execute(
            "INSERT OR REPLACE INTO ocr_books (book_id, language, stopped, choice)
             VALUES (?1, ?2, ?3, ?4)",
            params![book_id, job.language, job.stopped, job.choice],
        )?;
        Ok(())
    }

    /// The books whose reading goes on when the app opens.
    pub fn waiting(&self) -> Result<Vec<String>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT book_id FROM ocr_books WHERE NOT stopped ORDER BY rowid";
        let mut statement = conn.prepare(sql)?;
        let books = statement.query_map([], |row| row.get(0))?;
        Ok(books.collect::<Result<_, _>>()?)
    }

    /// A book without pages read changes nothing.
    pub fn delete(&self, book_id: &str) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM ocr_pages WHERE book_id = ?1", [book_id])?;
        tx.execute("DELETE FROM ocr_books WHERE book_id = ?1", [book_id])?;
        Ok(tx.commit()?)
    }

    fn conn(&self) -> MutexGuard<'_, Connection> {
        lock(&self.0)
    }
}

fn in_memory() -> Result<Connection, StoreError> {
    let conn = Connection::open_in_memory()?;
    conn.execute_batch(SCHEMA)?;
    Ok(conn)
}
