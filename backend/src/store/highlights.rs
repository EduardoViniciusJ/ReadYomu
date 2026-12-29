use readyomu_domain::{HighlightAnchor, HighlightColor, Location, NoteSource, PagePart, same_text};
use rusqlite::{Connection, Row, params};

use super::canvas::keep_highlight_as_text;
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

impl Passage {
    /// The same text in the same place. The rectangles of a PDF, and so its location,
    /// change a little with the zoom: there the units of the page's text tell.
    fn is_same_as(&self, other: &Self) -> bool {
        let same_place = match (&self.anchor, &other.anchor) {
            (HighlightAnchor::Pdf { parts: a }, HighlightAnchor::Pdf { parts: b }) => {
                let units = |part: &PagePart| (part.page, part.start, part.end);
                a.iter().map(units).eq(b.iter().map(units))
            }
            _ => self.location == other.location,
        };
        same_place && same_text(&self.quote, &other.quote)
    }
}

/// What came of a highlight the AI asked for.
#[derive(Debug, Clone, PartialEq)]
pub enum AiHighlight {
    /// Its id.
    Created(String),
    /// That text was already highlighted; nothing changed.
    Existing(Box<Highlight>),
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
    pub source: NoteSource,
    pub created_at: i64,
    pub updated_at: i64,
}

impl Library {
    /// Adds a highlight the user made and returns its id.
    pub fn add_highlight(
        &self,
        book_id: &str,
        passage: &Passage,
        color: HighlightColor,
        note: Option<&str>,
    ) -> Result<String, StoreError> {
        insert(
            &self.conn(),
            book_id,
            passage,
            color,
            note,
            NoteSource::User,
        )
    }

    /// The same for a highlight the AI made, unless one already shows there. The lock
    /// is held all along: two calls at once make only one.
    pub fn add_ai_highlight(
        &self,
        book_id: &str,
        passage: &Passage,
        color: HighlightColor,
        note: Option<&str>,
    ) -> Result<AiHighlight, StoreError> {
        let conn = self.conn();
        let same = list(&conn, book_id)?
            .into_iter()
            .find(|highlight| !highlight.orphan && highlight.passage.is_same_as(passage));
        if let Some(highlight) = same {
            return Ok(AiHighlight::Existing(Box::new(highlight)));
        }
        let id = insert(&conn, book_id, passage, color, note, NoteSource::Ai)?;
        Ok(AiHighlight::Created(id))
    }

    pub fn highlight(&self, id: &str) -> Result<Highlight, StoreError> {
        find(&self.conn(), id)
    }

    /// The highlights of a book, in reading order.
    pub fn highlights(&self, book_id: &str) -> Result<Vec<Highlight>, StoreError> {
        list(&self.conn(), book_id)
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

    /// Its cards on the canvas become text.
    pub fn delete_highlight(&self, id: &str) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        keep_highlight_as_text(&tx, id)?;
        found(tx.execute("DELETE FROM highlights WHERE id = ?1", [id])?)?;
        Ok(tx.commit()?)
    }
}

pub(super) fn find(conn: &Connection, id: &str) -> Result<Highlight, StoreError> {
    let sql = "SELECT * FROM highlights WHERE id = ?1";
    Ok(conn.query_row(sql, [id], read)?)
}

/// The color, the note or both at once; `None` leaves it as it is, and `Some(None)`
/// takes the note away.
pub(super) fn change(
    conn: &Connection,
    id: &str,
    color: Option<HighlightColor>,
    note: Option<Option<&str>>,
) -> Result<(), StoreError> {
    let color = color.map(HighlightColor::tag);
    found(conn.execute(
        "UPDATE highlights SET color = coalesce(?2, color),
            note = CASE WHEN ?3 THEN ?4 ELSE note END, updated_at = ?5
         WHERE id = ?1",
        params![id, color, note.is_some(), note.flatten(), now()],
    )?)
}

fn insert(
    conn: &Connection,
    book_id: &str,
    passage: &Passage,
    color: HighlightColor,
    note: Option<&str>,
    source: NoteSource,
) -> Result<String, StoreError> {
    let id = new_id();
    conn.execute(
        "INSERT INTO highlights (id, book_id, segment, offset, anchor, quote, prefix,
            suffix, color, note, source, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)",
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
            source.tag(),
            now(),
        ],
    )?;
    Ok(id)
}

fn list(conn: &Connection, book_id: &str) -> Result<Vec<Highlight>, StoreError> {
    let mut statement =
        conn.prepare("SELECT * FROM highlights WHERE book_id = ?1 ORDER BY segment, offset, id")?;
    let highlights = statement.query_map([book_id], read)?;
    Ok(highlights.collect::<Result<_, _>>()?)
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
        source: read_tag(row, "source", NoteSource::from_tag)?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}
