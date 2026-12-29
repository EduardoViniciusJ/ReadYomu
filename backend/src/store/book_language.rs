//! The language the user says a book is in.

use rusqlite::params;

use super::{Library, StoreError, found, now};

impl Library {
    /// `None` when the user did not correct it.
    pub fn book_language_choice(&self, id: &str) -> Result<Option<String>, StoreError> {
        let sql = "SELECT source_language FROM books WHERE id = ?1";
        Ok(self.conn().query_row(sql, [id], |row| row.get(0))?)
    }

    pub fn set_book_language_choice(
        &self,
        id: &str,
        language: Option<&str>,
    ) -> Result<(), StoreError> {
        found(self.conn().execute(
            "UPDATE books SET source_language = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, language, now()],
        )?)
    }
}
