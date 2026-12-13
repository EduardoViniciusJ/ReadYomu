use readyomu_domain::sort_key;
use rusqlite::{Error as SqlError, ffi, params};

use super::{Library, StoreError, found, new_id, now};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Collection {
    pub id: String,
    pub name: String,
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

    /// Every collection, by name.
    pub fn collections(&self) -> Result<Vec<Collection>, StoreError> {
        let conn = self.conn();
        let mut statement = conn.prepare("SELECT id, name FROM collections")?;
        let rows = statement.query_map([], |row| {
            Ok(Collection {
                id: row.get(0)?,
                name: row.get(1)?,
            })
        })?;
        let mut collections = rows.collect::<Result<Vec<_>, _>>()?;
        collections.sort_by_cached_key(|collection| sort_key(&collection.name));
        Ok(collections)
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

    /// Ids of the books of a collection, by title; removed books are left out.
    pub fn books_in(&self, id: &str) -> Result<Vec<String>, StoreError> {
        let conn = self.conn();
        let mut statement = conn.prepare(
            "SELECT books.id FROM collection_books
             JOIN books ON books.id = collection_books.book_id
             WHERE collection_id = ?1 AND removed_at IS NULL
             ORDER BY title_sort, books.id",
        )?;
        let ids = statement.query_map([id], |row| row.get(0))?;
        Ok(ids.collect::<Result<_, _>>()?)
    }
}

fn valid_name(name: &str) -> Result<&str, StoreError> {
    let name = name.trim();
    if name.is_empty() {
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
