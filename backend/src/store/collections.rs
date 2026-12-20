use readyomu_domain::sort_key;
use rusqlite::{Error as SqlError, ffi, params};

use super::{Library, StoreError, found, new_id, now};

/// Characters of a name, so that the sidebar and the menus can show it.
const MAX_NAME_LEN: usize = 100;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub book_ids: Vec<String>,
}

impl Library {
    /// Returns the id of the new collection.
    pub fn create_collection(&self, name: &str) -> Result<String, StoreError> {
        let id = new_id();
        let sql = "INSERT INTO collections (id, name, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?3)";
        self.conn()
            .execute(sql, params![id, valid_name(name)?, now()])
            .map_err(name_error)?;
        Ok(id)
    }

    pub fn rename_collection(&self, id: &str, name: &str) -> Result<(), StoreError> {
        let sql = "UPDATE collections SET name = ?2, updated_at = ?3 WHERE id = ?1";
        let rows = self
            .conn()
            .execute(sql, params![id, valid_name(name)?, now()])
            .map_err(name_error)?;
        found(rows)
    }

    /// The books stay in the library.
    pub fn delete_collection(&self, id: &str) -> Result<(), StoreError> {
        let sql = "DELETE FROM collections WHERE id = ?1";
        found(self.conn().execute(sql, [id])?)
    }

    /// Every collection, by name, with its books by title; removed books are left out.
    pub fn collections(&self) -> Result<Vec<Collection>, StoreError> {
        let conn = self.conn();
        let mut statement = conn.prepare(
            "SELECT collections.id, name, books.id FROM collections
             LEFT JOIN (collection_books JOIN books
                 ON books.id = collection_books.book_id AND removed_at IS NULL)
                 ON collection_id = collections.id
             ORDER BY collections.id, title_sort, books.id",
        )?;
        let mut rows = statement.query([])?;
        let mut collections: Vec<Collection> = Vec::new();
        while let Some(row) = rows.next()? {
            let id: String = row.get(0)?;
            if collections.last().is_none_or(|last| last.id != id) {
                collections.push(Collection {
                    id,
                    name: row.get(1)?,
                    book_ids: Vec::new(),
                });
            }
            let book_id: Option<String> = row.get(2)?;
            if let Some(collection) = collections.last_mut() {
                collection.book_ids.extend(book_id);
            }
        }
        collections.sort_by_cached_key(|collection| sort_key(&collection.name));
        Ok(collections)
    }

    pub fn has_collection(&self, id: &str) -> Result<bool, StoreError> {
        let sql = "SELECT EXISTS (SELECT 1 FROM collections WHERE id = ?1)";
        Ok(self.conn().query_row(sql, [id], |row| row.get(0))?)
    }

    /// Adding a book that is already there changes nothing.
    pub fn add_to_collection(&self, id: &str, book_id: &str) -> Result<(), StoreError> {
        self.conn().execute(
            "INSERT INTO collection_books (collection_id, book_id, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?3) ON CONFLICT DO NOTHING",
            params![id, book_id, now()],
        )?;
        Ok(())
    }

    /// Removing a book that is not there changes nothing.
    pub fn remove_from_collection(&self, id: &str, book_id: &str) -> Result<(), StoreError> {
        self.conn().execute(
            "DELETE FROM collection_books WHERE collection_id = ?1 AND book_id = ?2",
            [id, book_id],
        )?;
        Ok(())
    }
}

fn valid_name(name: &str) -> Result<&str, StoreError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME_LEN {
        return Err(StoreError::InvalidValue);
    }
    Ok(name)
}

fn name_error(error: SqlError) -> StoreError {
    match &error {
        SqlError::SqliteFailure(failure, _)
            if failure.extended_code.get() == ffi::SQLITE_CONSTRAINT_UNIQUE =>
        {
            StoreError::CollectionNameTaken
        }
        _ => error.into(),
    }
}
