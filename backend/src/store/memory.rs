//! What the AI remembers: facts of one book, and facts about the user, which count
//! only after the user accepts them.

use readyomu_domain::{MAX_BOOK_MEMORIES, MAX_PENDING_MEMORIES, MAX_USER_MEMORIES};
use rusqlite::{Connection, OptionalExtension, Row, params};

use super::{Library, StoreError, found, new_id, now};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Memory {
    pub id: String,
    pub text: String,
    /// Title of the book open when a fact about the user was saved, while it exists.
    pub from: Option<String>,
}

/// A fact of a book after the AI saved it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedMemory {
    /// The item that has the text now.
    pub id: String,
    /// `false`: it was already there, and nothing changed.
    pub saved: bool,
}

/// A fact about the user after the AI saved it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SavedUserMemory {
    /// `false`: it was already there.
    pub saved: bool,
    /// It waits for the user.
    pub pending: bool,
}

impl Library {
    /// In the order they were saved.
    pub fn book_memories(&self, book_id: &str) -> Result<Vec<Memory>, StoreError> {
        let sql = "SELECT id, body, NULL AS title FROM book_memories
             WHERE book_id = ?1 ORDER BY created_at, id";
        let conn = self.conn();
        let mut statement = conn.prepare(sql)?;
        let memories = statement.query_map([book_id], read)?;
        Ok(memories.collect::<Result<_, _>>()?)
    }

    /// Adds a fact, or puts it in the place of the item `replaces` of the same book.
    /// When another item already has the text, the replaced one only goes away.
    pub fn save_book_memory(
        &self,
        book_id: &str,
        text: &str,
        replaces: Option<&str>,
    ) -> Result<SavedMemory, StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        if let Some(id) = replaces {
            let sql = "SELECT 1 FROM book_memories WHERE book_id = ?1 AND id = ?2";
            tx.query_row(sql, [book_id, id], |_| Ok(()))?;
        }
        let sql = "SELECT id FROM book_memories WHERE book_id = ?1 AND body = ?2";
        let same = tx.query_row(sql, [book_id, text], |row| row.get::<_, String>(0));
        if let Some(id) = same.optional()? {
            let old = replaces.filter(|old| *old != id);
            if let Some(old) = old {
                let sql = "DELETE FROM book_memories WHERE book_id = ?1 AND id = ?2";
                tx.execute(sql, [book_id, old])?;
                tx.commit()?;
            }
            let saved = old.is_some();
            return Ok(SavedMemory { id, saved });
        }
        let id = match replaces {
            Some(id) => {
                let sql = "UPDATE book_memories SET body = ?2, updated_at = ?3 WHERE id = ?1";
                tx.execute(sql, params![id, text, now()])?;
                id.to_owned()
            }
            None => add_book_memory(&tx, book_id, text)?,
        };
        tx.commit()?;
        Ok(SavedMemory { id, saved: true })
    }

    /// The accepted facts about the user, or the ones that wait. Only the window may
    /// ask for the second: see `given_user_memories`.
    pub fn user_memories(&self, approved: bool) -> Result<Vec<Memory>, StoreError> {
        user_memories(&self.conn(), approved)
    }

    /// The facts about the user the AI may have: accepted, and with the memory on.
    /// `None` when it is off.
    pub fn given_user_memories(&self) -> Result<Option<Vec<Memory>>, StoreError> {
        let conn = self.conn();
        if !is_user_memory_on(&conn)? {
            return Ok(None);
        }
        user_memories(&conn, true).map(Some)
    }

    /// A new fact about the user waits: only `approve_user_memory` accepts it.
    pub fn save_user_memory(
        &self,
        book_id: &str,
        text: &str,
    ) -> Result<SavedUserMemory, StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        if !is_user_memory_on(&tx)? {
            return Err(StoreError::UserMemoryOff);
        }
        let sql = "SELECT approved FROM user_memories WHERE body = ?1 ORDER BY approved DESC";
        let same = tx.query_row(sql, [text], |row| row.get::<_, bool>(0));
        if let Some(approved) = same.optional()? {
            return Ok(SavedUserMemory {
                saved: false,
                pending: !approved,
            });
        }
        if count_user_memories(&tx, true)? >= MAX_USER_MEMORIES {
            return Err(StoreError::UserMemoryFull);
        }
        if count_user_memories(&tx, false)? >= MAX_PENDING_MEMORIES {
            return Err(StoreError::UserMemoryPending);
        }
        tx.execute(
            "INSERT INTO user_memories (id, body, approved, from_book, created_at, updated_at)
             VALUES (?1, ?2, 0, ?3, ?4, ?4)",
            params![new_id(), text, book_id, now()],
        )?;
        tx.commit()?;
        Ok(SavedUserMemory {
            saved: true,
            pending: true,
        })
    }

    /// The click of the user. Nothing else makes a fact about them count.
    pub fn approve_user_memory(&self, id: &str) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let sql = "SELECT approved FROM user_memories WHERE id = ?1";
        if tx.query_row(sql, [id], |row| row.get(0))? {
            return Ok(());
        }
        if count_user_memories(&tx, true)? >= MAX_USER_MEMORIES {
            return Err(StoreError::UserMemoryFull);
        }
        let sql = "UPDATE user_memories SET approved = 1, updated_at = ?2 WHERE id = ?1";
        tx.execute(sql, params![id, now()])?;
        Ok(tx.commit()?)
    }

    /// An item of any book, or about the user. The ids never repeat.
    pub fn delete_memory(&self, id: &str) -> Result<(), StoreError> {
        let conn = self.conn();
        let of_book = conn.execute("DELETE FROM book_memories WHERE id = ?1", [id])?;
        let of_user = conn.execute("DELETE FROM user_memories WHERE id = ?1", [id])?;
        found(of_book + of_user)
    }

    pub fn is_user_memory_on(&self) -> Result<bool, StoreError> {
        is_user_memory_on(&self.conn())
    }

    /// Turning it off deletes nothing.
    pub fn set_user_memory_on(&self, on: bool) -> Result<(), StoreError> {
        let sql = "UPDATE memory_settings SET user_on = ?1";
        found(self.conn().execute(sql, [on])?)
    }

    /// The AI saved something, and the user has not read yet that it does.
    pub fn is_memory_notice_due(&self) -> Result<bool, StoreError> {
        let sql = "SELECT NOT notice_seen AND (EXISTS (SELECT 1 FROM book_memories)
                OR EXISTS (SELECT 1 FROM user_memories)) FROM memory_settings";
        Ok(self.conn().query_row(sql, [], |row| row.get(0))?)
    }

    pub fn dismiss_memory_notice(&self) -> Result<(), StoreError> {
        let sql = "UPDATE memory_settings SET notice_seen = 1";
        found(self.conn().execute(sql, [])?)
    }
}

fn add_book_memory(conn: &Connection, book_id: &str, text: &str) -> Result<String, StoreError> {
    let sql = "SELECT count(*) FROM book_memories WHERE book_id = ?1";
    let count: u32 = conn.query_row(sql, [book_id], |row| row.get(0))?;
    if count as usize >= MAX_BOOK_MEMORIES {
        return Err(StoreError::BookMemoryFull);
    }
    let id = new_id();
    conn.execute(
        "INSERT INTO book_memories (id, book_id, body, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?4)",
        params![id, book_id, text, now()],
    )?;
    Ok(id)
}

fn user_memories(conn: &Connection, approved: bool) -> Result<Vec<Memory>, StoreError> {
    let sql = "SELECT user_memories.id, body, title FROM user_memories
         LEFT JOIN books ON books.id = from_book
         WHERE approved = ?1 ORDER BY user_memories.created_at, user_memories.id";
    let mut statement = conn.prepare(sql)?;
    let memories = statement.query_map([approved], read)?;
    Ok(memories.collect::<Result<_, _>>()?)
}

fn count_user_memories(conn: &Connection, approved: bool) -> Result<usize, StoreError> {
    let sql = "SELECT count(*) FROM user_memories WHERE approved = ?1";
    let count: u32 = conn.query_row(sql, [approved], |row| row.get(0))?;
    Ok(count as usize)
}

fn is_user_memory_on(conn: &Connection) -> Result<bool, StoreError> {
    let sql = "SELECT user_on FROM memory_settings";
    Ok(conn.query_row(sql, [], |row| row.get(0))?)
}

fn read(row: &Row) -> rusqlite::Result<Memory> {
    Ok(Memory {
        id: row.get("id")?,
        text: row.get("body")?,
        from: row.get("title")?,
    })
}
