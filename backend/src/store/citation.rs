use readyomu_domain::BookCitation;
use rusqlite::{OptionalExtension, params};

use super::{Library, StoreError, now, read_json, to_json};

impl Library {
    /// What the user filled for the book, if they did.
    pub fn citation(&self, book_id: &str) -> Result<Option<BookCitation>, StoreError> {
        let sql = "SELECT data FROM book_citation WHERE book_id = ?1";
        let found = self
            .conn()
            .query_row(sql, [book_id], |row| read_json(row, "data"))
            .optional()?;
        Ok(found)
    }

    pub fn save_citation(&self, book_id: &str, data: &BookCitation) -> Result<(), StoreError> {
        self.conn().execute(
            "INSERT INTO book_citation (book_id, data, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT (book_id) DO UPDATE SET data = ?2, updated_at = ?3",
            params![book_id, to_json(data)?, now()],
        )?;
        Ok(())
    }
}
