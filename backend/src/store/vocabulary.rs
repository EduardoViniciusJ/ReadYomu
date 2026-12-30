//! The words the user saved. They outlive the books they came from.

use readyomu_domain::NoteAnchor;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;

use super::{Library, StoreError, found, new_id, now, read_json, to_json};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Word {
    pub id: String,
    pub word: String,
    /// Empty when not known.
    pub language: String,
    pub translation: String,
    pub to_language: String,
    pub sentence: String,
    /// `None` when the book is not in the library anymore: nowhere to go back to.
    pub book_id: Option<String>,
    pub book_title: String,
    pub segment: u32,
    pub offset: u32,
    pub anchor: NoteAnchor,
    pub learned: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

/// A word to save, already checked.
#[derive(Debug, Clone)]
pub struct NewWord<'a> {
    pub word: &'a str,
    pub key: &'a str,
    pub language: &'a str,
    pub translation: &'a str,
    pub to_language: &'a str,
    pub sentence: &'a str,
    pub book_id: &'a str,
    pub book_title: &'a str,
    pub segment: u32,
    pub offset: u32,
    pub anchor: &'a NoteAnchor,
}

/// What saving did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SaveStatus {
    Saved,
    /// It was already there, and stays with its sentence.
    Exists,
    Replaced,
}

/// The book is told only while it is in the library.
const SELECT: &str = "SELECT vocab.*, CASE WHEN books.removed_at IS NULL THEN vocab.book_id END
     AS shown_book FROM vocab LEFT JOIN books ON books.id = vocab.book_id";

impl Library {
    /// One entry a word of a language. `replace`: an existing one takes the new sentence
    /// and place.
    pub fn save_word(
        &self,
        new: &NewWord,
        replace: bool,
    ) -> Result<(SaveStatus, Word), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let sql = "SELECT id FROM vocab WHERE language = ?1 AND word_key = ?2";
        let found = tx.query_row(sql, [new.language, new.key], |row| row.get::<_, String>(0));
        let (status, id) = match found.optional()? {
            None => (SaveStatus::Saved, insert(&tx, new)?),
            Some(id) if replace => {
                replace_word(&tx, &id, new)?;
                (SaveStatus::Replaced, id)
            }
            Some(id) => {
                fill_translation(&tx, &id, new)?;
                (SaveStatus::Exists, id)
            }
        };
        let word = one(&tx, &id)?;
        tx.commit()?;
        Ok((status, word))
    }

    /// The newest first.
    pub fn words(&self) -> Result<Vec<Word>, StoreError> {
        let conn = self.conn();
        let sql = format!("{SELECT} ORDER BY vocab.created_at DESC, vocab.id DESC");
        let mut statement = conn.prepare(&sql)?;
        let words = statement.query_map([], read)?;
        Ok(words.collect::<Result<_, _>>()?)
    }

    /// The same texts change nothing: the word does not count as edited.
    pub fn set_word_text(
        &self,
        id: &str,
        translation: &str,
        sentence: &str,
    ) -> Result<Word, StoreError> {
        let conn = self.conn();
        conn.execute(
            "UPDATE vocab SET translation = ?2, sentence = ?3,
                 updated_at = MAX(?4, updated_at + 1)
             WHERE id = ?1 AND (translation <> ?2 OR sentence <> ?3)",
            params![id, translation, sentence, now()],
        )?;
        one(&conn, id)
    }

    pub fn set_word_learned(&self, id: &str, learned: bool) -> Result<Word, StoreError> {
        let conn = self.conn();
        conn.execute(
            "UPDATE vocab SET learned_at = CASE WHEN ?2 THEN COALESCE(learned_at, ?3) END
             WHERE id = ?1",
            params![id, learned, now()],
        )?;
        one(&conn, id)
    }

    /// The oldest first. `only_new`: not yet exported or corrected since, and not learned.
    pub fn words_to_export(&self, only_new: bool) -> Result<Vec<Word>, StoreError> {
        let conn = self.conn();
        let sql = format!(
            "{SELECT} WHERE NOT ?1 OR (vocab.learned_at IS NULL
                 AND (vocab.exported_at IS NULL OR vocab.updated_at > vocab.exported_at))
             ORDER BY vocab.created_at, vocab.id"
        );
        let mut statement = conn.prepare(&sql)?;
        let words = statement.query_map([only_new], read)?;
        Ok(words.collect::<Result<_, _>>()?)
    }

    /// Keeps what was written of each: a correction made meanwhile is still new.
    pub fn mark_exported(&self, words: &[Word]) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        for word in words {
            tx.execute(
                "UPDATE vocab SET exported_at = ?2 WHERE id = ?1",
                params![word.id, word.updated_at],
            )?;
        }
        Ok(tx.commit()?)
    }

    pub fn delete_word(&self, id: &str) -> Result<(), StoreError> {
        let rows = self
            .conn()
            .execute("DELETE FROM vocab WHERE id = ?1", [id])?;
        found(rows)
    }
}

fn insert(conn: &Connection, new: &NewWord) -> Result<String, StoreError> {
    let id = new_id();
    conn.execute(
        "INSERT INTO vocab (id, word, word_key, language, translation, to_language, sentence,
             book_id, book_title, segment, offset, anchor, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)",
        params![
            id,
            new.word,
            new.key,
            new.language,
            new.translation,
            new.to_language,
            new.sentence,
            new.book_id,
            new.book_title,
            new.segment,
            new.offset,
            to_json(new.anchor)?,
            now(),
        ],
    )?;
    Ok(id)
}

/// The sentence and the place change together; an empty translation keeps the old one.
fn replace_word(conn: &Connection, id: &str, new: &NewWord) -> Result<(), StoreError> {
    fill_over(conn, id, new)?;
    conn.execute(
        "UPDATE vocab SET sentence = ?2, book_id = ?3, book_title = ?4, segment = ?5,
             offset = ?6, anchor = ?7, updated_at = MAX(?8, updated_at + 1)
         WHERE id = ?1",
        params![
            id,
            new.sentence,
            new.book_id,
            new.book_title,
            new.segment,
            new.offset,
            to_json(new.anchor)?,
            now(),
        ],
    )?;
    Ok(())
}

fn fill_over(conn: &Connection, id: &str, new: &NewWord) -> Result<(), StoreError> {
    conn.execute(
        "UPDATE vocab SET translation = ?2, to_language = ?3 WHERE id = ?1 AND ?2 <> ''",
        [id, new.translation, new.to_language],
    )?;
    Ok(())
}

/// A translation that arrives after the word: it never takes the place of another.
fn fill_translation(conn: &Connection, id: &str, new: &NewWord) -> Result<(), StoreError> {
    conn.execute(
        "UPDATE vocab SET translation = ?2, to_language = ?3, updated_at = MAX(?4, updated_at + 1)
         WHERE id = ?1 AND translation = '' AND ?2 <> ''",
        params![id, new.translation, new.to_language, now()],
    )?;
    Ok(())
}

fn one(conn: &Connection, id: &str) -> Result<Word, StoreError> {
    let sql = format!("{SELECT} WHERE vocab.id = ?1");
    Ok(conn.query_row(&sql, [id], read)?)
}

fn read(row: &Row) -> Result<Word, rusqlite::Error> {
    Ok(Word {
        id: row.get("id")?,
        word: row.get("word")?,
        language: row.get("language")?,
        translation: row.get("translation")?,
        to_language: row.get("to_language")?,
        sentence: row.get("sentence")?,
        book_id: row.get("shown_book")?,
        book_title: row.get("book_title")?,
        segment: row.get("segment")?,
        offset: row.get("offset")?,
        anchor: read_json(row, "anchor")?,
        learned: row.get::<_, Option<i64>>("learned_at")?.is_some(),
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}
