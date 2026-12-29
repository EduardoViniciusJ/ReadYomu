//! What the AI changed in the notes and highlights, so that the user can undo it.

use std::collections::HashMap;

use readyomu_domain::HighlightColor;
use rusqlite::{Connection, Row, params};

use super::{Highlight, Library, Note, StoreError, highlights, notes, now, read_tag};

/// Edits kept for each note or highlight.
const MAX_EDITS: u32 = 20;

/// A value before and after an edit.
#[derive(Debug, Clone, PartialEq)]
pub struct Change<T> {
    pub old: T,
    pub new: T,
}

impl<T: PartialEq> Change<T> {
    /// `None` if both are the same.
    fn between(old: T, new: T) -> Option<Self> {
        (old != new).then_some(Self { old, new })
    }
}

/// One edit of the AI, with only what it changed.
#[derive(Debug, Clone, PartialEq)]
pub struct AiEdit {
    /// Never used again, even after an undo.
    pub id: i64,
    /// The text of the note; `None` inside when the highlight had none.
    pub text: Option<Change<Option<String>>>,
    /// Only in a highlight.
    pub color: Option<Change<HighlightColor>>,
}

/// What an edit is of.
#[derive(Clone, Copy)]
pub(super) enum Owner {
    Note,
    Highlight,
}

impl Owner {
    pub(super) const fn column(self) -> &'static str {
        match self {
            Self::Note => "note_id",
            Self::Highlight => "highlight_id",
        }
    }

    const fn table(self) -> &'static str {
        match self {
            Self::Note => "notes",
            Self::Highlight => "highlights",
        }
    }
}

impl AiEdit {
    /// Whether what it changed is no longer as it left it: undoing loses that. `text` and
    /// `color` are the ones there now.
    pub fn changed_since(&self, text: Option<&str>, color: Option<HighlightColor>) -> bool {
        let other_text = |change: &Change<Option<String>>| change.new.as_deref() != text;
        let other_color = |change: &Change<HighlightColor>| Some(change.new) != color;
        self.text.as_ref().is_some_and(other_text) || self.color.as_ref().is_some_and(other_color)
    }
}

impl Library {
    /// Changes a note for the AI and gives it back as it was. All or nothing: the text
    /// from before is never lost.
    pub fn ai_edit_note(&self, id: &str, body: &str) -> Result<Note, StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let before = notes::find(&tx, id)?;
        let text = Change::between(Some(before.body.clone()), Some(body.to_owned()));
        keep(&tx, Owner::Note, id, text, None)?;
        notes::set_body(&tx, id, body)?;
        tx.commit()?;
        Ok(before)
    }

    /// The same for a highlight; `None` leaves the color or the note as it is.
    pub fn ai_edit_highlight(
        &self,
        id: &str,
        color: Option<HighlightColor>,
        note: Option<&str>,
    ) -> Result<Highlight, StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let before = highlights::find(&tx, id)?;
        let text = note.and_then(|note| Change::between(before.note.clone(), Some(note.into())));
        let new_color = color.and_then(|color| Change::between(before.color, color));
        keep(&tx, Owner::Highlight, id, text, new_color)?;
        highlights::change(&tx, id, color, note.map(Some))?;
        tx.commit()?;
        Ok(before)
    }

    /// The last edit of the AI in each note of a book, by the id of the note.
    pub fn last_note_edits(&self, book_id: &str) -> Result<HashMap<String, AiEdit>, StoreError> {
        last_edits(&self.conn(), Owner::Note, book_id)
    }

    /// The same for the highlights.
    pub fn last_highlight_edits(
        &self,
        book_id: &str,
    ) -> Result<HashMap<String, AiEdit>, StoreError> {
        last_edits(&self.conn(), Owner::Highlight, book_id)
    }
}

/// Keeps an edit, unless it changed nothing.
fn keep(
    conn: &Connection,
    owner: Owner,
    id: &str,
    text: Option<Change<Option<String>>>,
    color: Option<Change<HighlightColor>>,
) -> Result<(), StoreError> {
    if text.is_none() && color.is_none() {
        return Ok(());
    }
    let sql = format!(
        "INSERT INTO ai_edits ({}, text_changed, old_text, new_text, old_color, new_color,
            created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        owner.column()
    );
    let text_changed = text.is_some();
    let (old_text, new_text) = text.map_or((None, None), |text| (text.old, text.new));
    let (old_color, new_color) = tags(color);
    conn.execute(
        &sql,
        params![
            id,
            text_changed,
            old_text,
            new_text,
            old_color,
            new_color,
            now()
        ],
    )?;
    drop_oldest(conn, owner, id)
}

/// Past the limit, the second edit goes away and the first takes what it did. So the
/// first always has the text and the color from before the AI.
fn drop_oldest(conn: &Connection, owner: Owner, id: &str) -> Result<(), StoreError> {
    let column = owner.column();
    let count = format!("SELECT count(*) FROM ai_edits WHERE {column} = ?1");
    let count: u32 = conn.query_row(&count, [id], |row| row.get(0))?;
    if count <= MAX_EDITS {
        return Ok(());
    }
    let oldest =
        format!("SELECT * FROM ai_edits WHERE {column} = ?1 ORDER BY id LIMIT 1 OFFSET ?2");
    let nth = |at: u32| conn.query_row(&oldest, params![id, at], read);
    let (first, second) = (nth(0)?, nth(1)?);
    conn.execute("DELETE FROM ai_edits WHERE id = ?1", [second.id])?;
    let text = join(first.text, second.text);
    let text_changed = text.is_some();
    let (old_text, new_text) = text.map_or((None, None), |text| (text.old, text.new));
    let (old_color, new_color) = tags(join(first.color, second.color));
    conn.execute(
        "UPDATE ai_edits SET text_changed = ?2, old_text = ?3, new_text = ?4, old_color = ?5,
            new_color = ?6
         WHERE id = ?1",
        params![
            first.id,
            text_changed,
            old_text,
            new_text,
            old_color,
            new_color
        ],
    )?;
    Ok(())
}

/// Two changes, one after the other, as one.
fn join<T>(first: Option<Change<T>>, second: Option<Change<T>>) -> Option<Change<T>> {
    match (first, second) {
        (Some(first), Some(second)) => Some(Change {
            old: first.old,
            new: second.new,
        }),
        (first, second) => first.or(second),
    }
}

fn tags(color: Option<Change<HighlightColor>>) -> (Option<&'static str>, Option<&'static str>) {
    let tags = color.map(|color| (color.old.tag(), color.new.tag()));
    tags.unzip()
}

fn last_edits(
    conn: &Connection,
    owner: Owner,
    book_id: &str,
) -> Result<HashMap<String, AiEdit>, StoreError> {
    let (column, table) = (owner.column(), owner.table());
    let mut statement = conn.prepare(&format!(
        "SELECT * FROM ai_edits WHERE id IN (
            SELECT max(ai_edits.id) FROM ai_edits JOIN {table} ON {table}.id = {column}
            WHERE book_id = ?1 GROUP BY {column})"
    ))?;
    let edits = statement.query_map([book_id], |row| Ok((row.get(column)?, read(row)?)))?;
    Ok(edits.collect::<Result<_, _>>()?)
}

pub(super) fn read(row: &Row) -> rusqlite::Result<AiEdit> {
    let text = Change {
        old: row.get("old_text")?,
        new: row.get("new_text")?,
    };
    let has_color = row.get::<_, Option<String>>("old_color")?.is_some();
    let color = |column| read_tag(row, column, HighlightColor::from_tag);
    let color = has_color.then(|| {
        Ok::<_, rusqlite::Error>(Change {
            old: color("old_color")?,
            new: color("new_color")?,
        })
    });
    Ok(AiEdit {
        id: row.get("id")?,
        text: row.get::<_, bool>("text_changed")?.then_some(text),
        color: color.transpose()?,
    })
}
