use readyomu_domain::{HighlightAnchor, HighlightColor, Location};
use rusqlite::{Row, params};

use super::{Library, StoreError, found, new_id, now, read_json, read_tag, to_json};

/// The highlighted text and where it is.
#[derive(Debug, Clone, PartialEq)]
pub struct Passage {
    /// Only orders the highlights: the anchor holds the exact place.
    pub location: Location,
    pub anchor: HighlightAnchor,
    pub quote: String,
    /// Text right before and after, to find the quote again if the place changes.
    pub prefix: String,
    pub suffix: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Highlight {
    pub id: String,
    pub book_id: String,
    pub passage: Passage,
    pub color: HighlightColor,
    pub note: Option<String>,
    /// The quote was not found in the book.
    pub orphan: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

impl Library {
    /// Returns the id of the new highlight.
    pub fn add_highlight(
        &self,
        book_id: &str,
        passage: &Passage,
        color: HighlightColor,
        note: Option<&str>,
    ) -> Result<String, StoreError> {
        let id = new_id();
        self.conn().execute(
            "INSERT INTO highlights (id, book_id, segment, offset, anchor, quote, prefix,
                suffix, color, note, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
            params![
                id,
                book_id,
                passage.location.segment,
                passage.location.offset,
                to_json(&passage.anchor)?,
                passage.quote,
                passage.prefix,
                passage.suffix,
                color.tag(),
                note,
                now(),
            ],
        )?;
        Ok(id)
    }

    pub fn highlight(&self, id: &str) -> Result<Highlight, StoreError> {
        let sql = "SELECT * FROM highlights WHERE id = ?1";
        Ok(self.conn().query_row(sql, [id], read)?)
    }

    /// The highlights of a book, in reading order.
    pub fn highlights(&self, book_id: &str) -> Result<Vec<Highlight>, StoreError> {
        let conn = self.conn();
        let mut statement = conn
            .prepare("SELECT * FROM highlights WHERE book_id = ?1 ORDER BY segment, offset, id")?;
        let highlights = statement.query_map([book_id], read)?;
        Ok(highlights.collect::<Result<_, _>>()?)
    }

    pub fn set_highlight_color(&self, id: &str, color: HighlightColor) -> Result<(), StoreError> {
        found(self.conn().execute(
            "UPDATE highlights SET color = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, color.tag(), now()],
        )?)
    }

    pub fn set_highlight_note(&self, id: &str, note: Option<&str>) -> Result<(), StoreError> {
        found(self.conn().execute(
            "UPDATE highlights SET note = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, note, now()],
        )?)
    }

    /// The highlight has a place again, so it is no longer an orphan.
    pub fn move_highlight(&self, id: &str, passage: &Passage) -> Result<(), StoreError> {
        found(self.conn().execute(
            "UPDATE highlights SET segment = ?2, offset = ?3, anchor = ?4, quote = ?5,
                prefix = ?6, suffix = ?7, orphan = 0, updated_at = ?8
             WHERE id = ?1",
            params![
                id,
                passage.location.segment,
                passage.location.offset,
                to_json(&passage.anchor)?,
                passage.quote,
                passage.prefix,
                passage.suffix,
                now(),
            ],
        )?)
    }

    pub fn mark_highlight_orphan(&self, id: &str) -> Result<(), StoreError> {
        found(self.conn().execute(
            "UPDATE highlights SET orphan = 1, updated_at = ?2 WHERE id = ?1",
            params![id, now()],
        )?)
    }

    pub fn delete_highlight(&self, id: &str) -> Result<(), StoreError> {
        let sql = "DELETE FROM highlights WHERE id = ?1";
        found(self.conn().execute(sql, [id])?)
    }
}

fn read(row: &Row) -> rusqlite::Result<Highlight> {
    Ok(Highlight {
        id: row.get("id")?,
        book_id: row.get("book_id")?,
        passage: Passage {
            location: Location {
                segment: row.get("segment")?,
                offset: row.get("offset")?,
            },
            anchor: read_json(row, "anchor")?,
            quote: row.get("quote")?,
            prefix: row.get("prefix")?,
            suffix: row.get("suffix")?,
        },
        color: read_tag(row, "color", HighlightColor::from_tag)?,
        note: row.get("note")?,
        orphan: row.get("orphan")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}
