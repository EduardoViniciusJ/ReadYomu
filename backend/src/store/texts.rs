use std::{
    path::Path,
    sync::{Mutex, MutexGuard},
};

use rusqlite::{Connection, OpenFlags, OptionalExtension, params};

use super::{StoreError, lock};

/// Reads the text in `content.db` through a connection of its own, so that going over
/// every book never makes the reader wait.
#[derive(Debug)]
pub struct Texts(Mutex<Connection>);

impl Texts {
    pub(super) fn open(path: &Path) -> Result<Self, StoreError> {
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY;
        Ok(Self(Mutex::new(Connection::open_with_flags(path, flags)?)))
    }

    /// Another connection to the same file.
    pub(crate) fn another(&self) -> Result<Self, StoreError> {
        let path = self.conn().path().map(str::to_owned);
        Self::open(Path::new(&path.ok_or(StoreError::InvalidValue)?))
    }

    /// Extractor that produced the text; `None` if the book has no text saved.
    pub fn version(&self, book_id: &str) -> Result<Option<u32>, StoreError> {
        let sql = "SELECT extractor_version FROM book_content WHERE book_id = ?1";
        let version = self.conn().query_row(sql, [book_id], |row| row.get(0));
        Ok(version.optional()?)
    }

    /// Reads one segment, if the book has it.
    pub fn segment<T>(
        &self,
        book_id: &str,
        segment: u32,
        read: impl FnOnce(&str) -> T,
    ) -> Result<Option<T>, StoreError> {
        let sql = "SELECT text FROM book_segments WHERE book_id = ?1 AND segment = ?2";
        let conn = self.conn();
        let answer = conn.query_row(sql, params![book_id, segment], |row| {
            Ok(read(row.get_ref(0)?.as_str()?))
        });
        Ok(answer.optional()?)
    }

    /// Reads the segments in order until `visit` returns `false`.
    pub fn scan(
        &self,
        book_id: &str,
        mut visit: impl FnMut(u32, &str) -> bool,
    ) -> Result<(), StoreError> {
        let conn = self.conn();
        let sql = "SELECT segment, text FROM book_segments WHERE book_id = ?1 ORDER BY segment";
        let mut statement = conn.prepare(sql)?;
        let mut rows = statement.query([book_id])?;
        while let Some(row) = rows.next()? {
            let text = row.get_ref(1)?.as_str().map_err(rusqlite::Error::from)?;
            if !visit(row.get(0)?, text) {
                break;
            }
        }
        Ok(())
    }

    fn conn(&self) -> MutexGuard<'_, Connection> {
        lock(&self.0)
    }
}
