use readyomu_domain::Location;
use rusqlite::{OptionalExtension, Row, params};

use super::{Library, StoreError, now};

/// Where the reading stopped.
#[derive(Debug, Clone, PartialEq)]
pub struct Position {
    pub location: Location,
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

// SQLite evaluates every SET with the old values, so the pair moves together.
const SAVE: &str = "INSERT INTO positions (book_id, segment, offset, cfi, progress,
        max_segment, max_offset, created_at, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
    ON CONFLICT (book_id) DO UPDATE SET
        segment = excluded.segment, offset = excluded.offset, cfi = excluded.cfi,
        progress = excluded.progress, updated_at = excluded.updated_at,
        max_segment = CASE
            WHEN (excluded.max_segment, excluded.max_offset) > (max_segment, max_offset)
            THEN excluded.max_segment ELSE max_segment END,
        max_offset = CASE
            WHEN (excluded.max_segment, excluded.max_offset) > (max_segment, max_offset)
            THEN excluded.max_offset ELSE max_offset END";

impl Library {
    /// `reached` is how far the user got by reading in sequence; pass `None` after
    /// a jump. What was already reached never goes back.
    pub fn save_position(
        &self,
        book_id: &str,
        position: &Position,
        reached: Option<Location>,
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
            ],
        )?;
        Ok(())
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
            cfi: row.get("cfi")?,
            progress: row.get("progress")?,
        },
        reached: Location {
            segment: row.get("max_segment")?,
            offset: row.get("max_offset")?,
        },
    })
}
