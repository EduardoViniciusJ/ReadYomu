use readyomu_domain::{Arrival, Location};
use rusqlite::{OptionalExtension, Row, params};

use super::{Library, StoreError, found, now};

/// Where the reading stopped.
#[derive(Debug, Clone, PartialEq)]
pub struct Position {
    pub location: Location,
    /// PDF only: how far across the page, from 0 to 1000. `None` in a whole, upright page.
    pub x: Option<u32>,
    /// EPUB only: the exact place to reopen.
    pub cfi: Option<String>,
    /// From 0 to 1.
    pub progress: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SavedPosition {
    pub position: Position,
    /// How far the user has read: nothing after it may be revealed.
    pub reached: Location,
}

// SQLite evaluates every SET with the old values, so the pair moves together. A jump
// carries the start of the page count with it: the pages it skips were not read.
const SAVE: &str = "INSERT INTO positions (book_id, segment, offset, cfi, progress,
        max_segment, max_offset, created_at, updated_at, x)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?10)
    ON CONFLICT (book_id) DO UPDATE SET
        segment = excluded.segment, offset = excluded.offset, x = excluded.x, cfi = excluded.cfi,
        counted_progress = counted_progress + iif(?9, excluded.progress - progress, 0),
        progress = excluded.progress, updated_at = excluded.updated_at,
        max_segment = CASE
            WHEN (excluded.max_segment, excluded.max_offset) > (max_segment, max_offset)
            THEN excluded.max_segment ELSE max_segment END,
        max_offset = CASE
            WHEN (excluded.max_segment, excluded.max_offset) > (max_segment, max_offset)
            THEN excluded.max_offset ELSE max_offset END";

const MARK_READ: &str = "UPDATE positions SET updated_at = ?2,
        max_segment = CASE WHEN (segment, offset) > (max_segment, max_offset)
            THEN segment ELSE max_segment END,
        max_offset = CASE WHEN (segment, offset) > (max_segment, max_offset)
            THEN offset ELSE max_offset END
    WHERE book_id = ?1";

impl Library {
    /// `reached` is how far the user got by reading in sequence; pass `None` after
    /// a jump. What was already reached never goes back.
    pub fn save_position(
        &self,
        book_id: &str,
        position: &Position,
        reached: Option<Location>,
        arrival: Arrival,
    ) -> Result<(), StoreError> {
        if !(0.0..=1.0).contains(&position.progress) {
            return Err(StoreError::InvalidValue);
        }
        let reached = reached.unwrap_or_default();
        self.conn().execute(
            SAVE,
            params![
                book_id,
                position.location.segment,
                position.location.offset,
                position.cfi,
                position.progress,
                reached.segment,
                reached.offset,
                now(),
                arrival == Arrival::Jump,
                position.x,
            ],
        )?;
        Ok(())
    }

    /// Everything up to where the reading stopped counts as read. Not found if
    /// the book was never opened.
    pub fn mark_read_until_here(&self, book_id: &str) -> Result<(), StoreError> {
        found(self.conn().execute(MARK_READ, params![book_id, now()])?)
    }

    /// `None` if the book was never opened.
    pub fn position(&self, book_id: &str) -> Result<Option<SavedPosition>, StoreError> {
        let sql = "SELECT * FROM positions WHERE book_id = ?1";
        Ok(self.conn().query_row(sql, [book_id], read).optional()?)
    }
}

fn read(row: &Row) -> rusqlite::Result<SavedPosition> {
    Ok(SavedPosition {
        position: Position {
            location: Location {
                segment: row.get("segment")?,
                offset: row.get("offset")?,
            },
            x: row.get("x")?,
            cfi: row.get("cfi")?,
            progress: row.get("progress")?,
        },
        reached: Location {
            segment: row.get("max_segment")?,
            offset: row.get("max_offset")?,
        },
    })
}
