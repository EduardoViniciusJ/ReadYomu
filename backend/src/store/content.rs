use std::{
    fs, io,
    path::Path,
    sync::{Mutex, MutexGuard},
};

use rusqlite::{Connection, OptionalExtension, Row, TransactionBehavior, params};

use super::{StoreError, found, lock, migrations};

const SCHEMA: &str = include_str!("content.sql");
/// A file of any other version is deleted and built again.
const VERSION: usize = 1;

/// `content.db`: the text and the table of contents of the books.
#[derive(Debug)]
pub struct Content(Mutex<Connection>);

/// A piece of a book: an EPUB chapter, a PDF page or a whole TXT.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Segment {
    /// Internal file, EPUB only.
    pub href: Option<String>,
    pub text: String,
    pub needs_ocr: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TocEntry {
    /// Level in the tree, from 0.
    pub depth: u32,
    pub title: String,
    pub segment: u32,
    /// Anchor inside the chapter, EPUB only.
    pub fragment: Option<String>,
}

impl Content {
    pub(super) fn open(path: &Path) -> Result<Self, StoreError> {
        Ok(Self(Mutex::new(open_rebuildable(path, SCHEMA, VERSION)?)))
    }

    /// Saves the text of a book, replacing the one it had.
    pub fn save(
        &self,
        book_id: &str,
        extractor_version: u32,
        segments: &[Segment],
        toc: &[TocEntry],
    ) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        delete(&tx, book_id)?;
        tx.execute(
            "INSERT INTO book_content (book_id, extractor_version) VALUES (?1, ?2)",
            params![book_id, extractor_version],
        )?;
        insert_segments(&tx, book_id, segments)?;
        insert_toc(&tx, book_id, toc)?;
        Ok(tx.commit()?)
    }

    /// Extractor that produced the text; `None` if the book has no text saved.
    pub fn extractor_version(&self, book_id: &str) -> Result<Option<u32>, StoreError> {
        let sql = "SELECT extractor_version FROM book_content WHERE book_id = ?1";
        let version = self.conn().query_row(sql, [book_id], |row| row.get(0));
        Ok(version.optional()?)
    }

    pub fn segment(&self, book_id: &str, segment: u32) -> Result<Option<Segment>, StoreError> {
        let sql = "SELECT * FROM book_segments WHERE book_id = ?1 AND segment = ?2";
        let conn = self.conn();
        let row = conn.query_row(sql, params![book_id, segment], read_segment);
        Ok(row.optional()?)
    }

    /// The pages that are only a picture, in order. They stay marked after they are read.
    pub fn scanned(&self, book_id: &str) -> Result<Vec<u32>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT segment FROM book_segments
                   WHERE book_id = ?1 AND needs_ocr ORDER BY segment";
        let mut statement = conn.prepare(sql)?;
        let pages = statement.query_map([book_id], |row| row.get(0))?;
        Ok(pages.collect::<Result<_, _>>()?)
    }

    /// The pages whose text was read by OCR, in order.
    pub fn read_by_ocr(&self, book_id: &str) -> Result<Vec<u32>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT segment FROM book_segments
                   WHERE book_id = ?1 AND needs_ocr AND text <> '' ORDER BY segment";
        let mut statement = conn.prepare(sql)?;
        let pages = statement.query_map([book_id], |row| row.get(0))?;
        Ok(pages.collect::<Result<_, _>>()?)
    }

    /// Gives a text to a page that is only a picture. `NotFound` for any other page, whose
    /// text is the one of the file.
    pub fn set_scanned_text(
        &self,
        book_id: &str,
        segment: u32,
        text: &str,
    ) -> Result<(), StoreError> {
        found(self.conn().execute(
            "UPDATE book_segments SET text = ?3
             WHERE book_id = ?1 AND segment = ?2 AND needs_ocr",
            params![book_id, segment, text],
        )?)
    }

    /// The whole text, in reading order.
    pub fn segments(&self, book_id: &str) -> Result<Vec<Segment>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT * FROM book_segments WHERE book_id = ?1 ORDER BY segment";
        let mut statement = conn.prepare(sql)?;
        let segments = statement.query_map([book_id], read_segment)?;
        Ok(segments.collect::<Result<_, _>>()?)
    }

    /// Reads the text from segment `from` on, in order, until `visit` returns
    /// `false`. Only one segment is in memory at a time. `NotFound` if the book
    /// has no text.
    pub fn scan(
        &self,
        book_id: &str,
        from: u32,
        mut visit: impl FnMut(u32, &str) -> bool,
    ) -> Result<(), StoreError> {
        let conn = self.conn();
        let sql = "SELECT 1 FROM book_content WHERE book_id = ?1";
        conn.query_row(sql, [book_id], |_| Ok(()))?;
        let sql = "SELECT segment, text FROM book_segments
                   WHERE book_id = ?1 AND segment >= ?2 ORDER BY segment";
        let mut statement = conn.prepare(sql)?;
        let mut rows = statement.query(params![book_id, from])?;
        while let Some(row) = rows.next()? {
            let text = row.get_ref(1)?.as_str().map_err(rusqlite::Error::from)?;
            if !visit(row.get(0)?, text) {
                break;
            }
        }
        Ok(())
    }

    pub fn toc(&self, book_id: &str) -> Result<Vec<TocEntry>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT * FROM book_toc WHERE book_id = ?1 ORDER BY ord";
        let mut statement = conn.prepare(sql)?;
        let entries = statement.query_map([book_id], read_toc_entry)?;
        Ok(entries.collect::<Result<_, _>>()?)
    }

    /// Characters of each segment, in order.
    pub fn lengths(&self, book_id: &str) -> Result<Vec<u64>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT length(text) FROM book_segments WHERE book_id = ?1 ORDER BY segment";
        let mut statement = conn.prepare(sql)?;
        let lengths = statement.query_map([book_id], |row| row.get::<_, i64>(0))?;
        let lengths = lengths.collect::<Result<Vec<_>, _>>()?;
        Ok(lengths.into_iter().map(i64::unsigned_abs).collect())
    }

    /// Characters of the whole book.
    pub fn chars(&self, book_id: &str) -> Result<u64, StoreError> {
        let sql = "SELECT coalesce(SUM(length(text)), 0) FROM book_segments WHERE book_id = ?1";
        let chars: i64 = self.conn().query_row(sql, [book_id], |row| row.get(0))?;
        Ok(chars.unsigned_abs())
    }

    /// Deleting a book without text changes nothing.
    pub fn delete(&self, book_id: &str) -> Result<(), StoreError> {
        delete(&self.conn(), book_id)
    }

    fn conn(&self) -> MutexGuard<'_, Connection> {
        lock(&self.0)
    }
}

/// Opens a database that can always be built again: a damaged file, or one of another
/// version, is deleted and starts empty.
pub(super) fn open_rebuildable(
    path: &Path,
    schema: &str,
    version: usize,
) -> Result<Connection, StoreError> {
    if path.exists() && !is_current(path, version)? {
        delete_files(path)?;
    }
    let mut conn = migrations::connect(path)?;
    migrations::enable_foreign_keys(&conn)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if migrations::version(&tx)? == 0 {
        tx.execute_batch(schema)?;
        tx.pragma_update(None, "user_version", version as u32)?;
    }
    tx.commit()?;
    Ok(conn)
}

fn is_current(path: &Path, current: usize) -> Result<bool, StoreError> {
    match migrations::file_version(path) {
        Ok(version) => Ok(version == current),
        Err(error) if error.is_damaged_file() => Ok(false),
        Err(error) => Err(error),
    }
}

fn delete_files(path: &Path) -> Result<(), StoreError> {
    for suffix in ["", "-wal", "-shm"] {
        let mut file = path.as_os_str().to_owned();
        file.push(suffix);
        match fs::remove_file(file) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
    }
    Ok(())
}

/// Segments and table of contents go along (ON DELETE CASCADE).
fn delete(conn: &Connection, book_id: &str) -> Result<(), StoreError> {
    conn.execute("DELETE FROM book_content WHERE book_id = ?1", [book_id])?;
    Ok(())
}

fn insert_segments(
    conn: &Connection,
    book_id: &str,
    segments: &[Segment],
) -> Result<(), StoreError> {
    let mut statement = conn.prepare(
        "INSERT INTO book_segments (book_id, segment, href, text, needs_ocr)
         VALUES (?1, ?2, ?3, ?4, ?5)",
    )?;
    for (number, segment) in (0_u32..).zip(segments) {
        let Segment {
            href,
            text,
            needs_ocr,
        } = segment;
        statement.execute(params![book_id, number, href, text, needs_ocr])?;
    }
    Ok(())
}

fn insert_toc(conn: &Connection, book_id: &str, toc: &[TocEntry]) -> Result<(), StoreError> {
    let mut statement = conn.prepare(
        "INSERT INTO book_toc (book_id, ord, depth, title, segment, fragment)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
    )?;
    for (ord, entry) in (0_u32..).zip(toc) {
        let TocEntry {
            depth,
            title,
            segment,
            fragment,
        } = entry;
        statement.execute(params![book_id, ord, depth, title, segment, fragment])?;
    }
    Ok(())
}

fn read_segment(row: &Row) -> rusqlite::Result<Segment> {
    Ok(Segment {
        href: row.get("href")?,
        text: row.get("text")?,
        needs_ocr: row.get("needs_ocr")?,
    })
}

fn read_toc_entry(row: &Row) -> rusqlite::Result<TocEntry> {
    Ok(TocEntry {
        depth: row.get("depth")?,
        title: row.get("title")?,
        segment: row.get("segment")?,
        fragment: row.get("fragment")?,
    })
}
