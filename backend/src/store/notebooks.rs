use rusqlite::{OptionalExtension, params};

use super::{Library, StoreError, now};

impl Library {
    /// The notebook of a book; empty when nothing was written yet.
    pub fn notebook(&self, book_id: &str) -> Result<String, StoreError> {
        let sql = "SELECT body FROM notebooks WHERE book_id = ?1";
        let body = self.conn().query_row(sql, [book_id], |row| row.get(0));
        Ok(body.optional()?.unwrap_or_default())
    }

    /// Replaces the whole text.
    pub fn set_notebook(&self, book_id: &str, body: &str) -> Result<(), StoreError> {
        self.conn().execute(
            "INSERT INTO notebooks (book_id, body, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?3)
             ON CONFLICT (book_id) DO UPDATE SET body = ?2, updated_at = ?3",
            params![book_id, body, now()],
        )?;
        Ok(())
    }
}
