use readyomu_domain::{Location, NoteAnchor, NoteSource};
use rusqlite::{Connection, Row, params};

use super::canvas::keep_note_as_text;
use super::{Library, StoreError, found, new_id, now, read_json, read_tag, to_json};

/// The point a note is attached to.
#[derive(Debug, Clone, PartialEq)]
pub struct NotePoint {
    /// Only orders the notes: the anchor holds the exact place.
    pub location: Location,
    pub anchor: NoteAnchor,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Note {
    pub id: String,
    pub book_id: String,
    /// `None` in a note of the whole book.
    pub point: Option<NotePoint>,
    pub body: String,
    pub source: NoteSource,
    pub created_at: i64,
    pub updated_at: i64,
}

impl Library {
    /// Adds a note the user wrote and returns its id.
    pub fn add_note(
        &self,
        book_id: &str,
        point: Option<&NotePoint>,
        body: &str,
    ) -> Result<String, StoreError> {
        self.insert_note(book_id, point, body, NoteSource::User)
    }

    /// The same for a note the AI wrote, always at a point of the book.
    pub fn add_ai_note(
        &self,
        book_id: &str,
        point: &NotePoint,
        body: &str,
    ) -> Result<String, StoreError> {
        self.insert_note(book_id, Some(point), body, NoteSource::Ai)
    }

    fn insert_note(
        &self,
        book_id: &str,
        point: Option<&NotePoint>,
        body: &str,
        source: NoteSource,
    ) -> Result<String, StoreError> {
        let id = new_id();
        self.conn().execute(
            "INSERT INTO notes (id, book_id, segment, offset, anchor, body, source,
                created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
            params![
                id,
                book_id,
                point.map(|point| point.location.segment),
                point.map(|point| point.location.offset),
                point.map(|point| to_json(&point.anchor)).transpose()?,
                body,
                source.tag(),
                now(),
            ],
        )?;
        Ok(id)
    }

    pub fn note(&self, id: &str) -> Result<Note, StoreError> {
        find(&self.conn(), id)
    }

    /// The notes of a book: those of the whole book (NULL sorts first), then in
    /// reading order.
    pub fn notes(&self, book_id: &str) -> Result<Vec<Note>, StoreError> {
        let conn = self.conn();
        let mut statement =
            conn.prepare("SELECT * FROM notes WHERE book_id = ?1 ORDER BY segment, offset, id")?;
        let notes = statement.query_map([book_id], read)?;
        Ok(notes.collect::<Result<_, _>>()?)
    }

    /// For the user. An edit of the AI is `ai_edit_note`, which can be undone.
    pub fn edit_note(&self, id: &str, body: &str) -> Result<(), StoreError> {
        set_body(&self.conn(), id, body)
    }

    /// Its cards on the canvas become text.
    pub fn delete_note(&self, id: &str) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        keep_note_as_text(&tx, id)?;
        found(tx.execute("DELETE FROM notes WHERE id = ?1", [id])?)?;
        Ok(tx.commit()?)
    }
}

pub(super) fn find(conn: &Connection, id: &str) -> Result<Note, StoreError> {
    let sql = "SELECT * FROM notes WHERE id = ?1";
    Ok(conn.query_row(sql, [id], read)?)
}

pub(super) fn set_body(conn: &Connection, id: &str, body: &str) -> Result<(), StoreError> {
    found(conn.execute(
        "UPDATE notes SET body = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, body, now()],
    )?)
}

/// `None` without a segment.
pub(super) fn read_point(row: &Row) -> rusqlite::Result<Option<NotePoint>> {
    let Some(segment) = row.get("segment")? else {
        return Ok(None);
    };
    Ok(Some(NotePoint {
        location: Location {
            segment,
            offset: row.get("offset")?,
        },
        anchor: read_json(row, "anchor")?,
    }))
}

fn read(row: &Row) -> rusqlite::Result<Note> {
    Ok(Note {
        id: row.get("id")?,
        book_id: row.get("book_id")?,
        point: read_point(row)?,
        body: row.get("body")?,
        source: read_tag(row, "source", NoteSource::from_tag)?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}
