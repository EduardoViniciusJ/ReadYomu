use readyomu_domain::Location;
use rusqlite::{OptionalExtension, Row, params};

use super::{Library, Position, StoreError, now};

impl Library {
    /// `None` if the book was never split.
    pub fn side_place(&self, book_id: &str) -> Result<Option<Position>, StoreError> {
        let sql = "SELECT * FROM side_places WHERE book_id = ?1";
        Ok(self.conn().query_row(sql, [book_id], read).optional()?)
    }

    /// Replaces the place of the second side. It is not reading: nothing else changes.
    pub fn set_side_place(&self, book_id: &str, place: &Position) -> Result<(), StoreError> {
        if !(0.0..=1.0).contains(&place.progress) {
            return Err(StoreError::InvalidValue);
        }
        self.conn().execute(
            "INSERT INTO side_places (book_id, segment, offset, x, cfi, progress,
                created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
             ON CONFLICT (book_id) DO UPDATE SET segment = ?2, offset = ?3, x = ?4,
                cfi = ?5, progress = ?6, updated_at = ?7",
            params![
                book_id,
                place.location.segment,
                place.location.offset,
                place.x,
                place.cfi,
                place.progress,
                now(),
            ],
        )?;
        Ok(())
    }
}

fn read(row: &Row) -> rusqlite::Result<Position> {
    Ok(Position {
        location: Location {
            segment: row.get("segment")?,
            offset: row.get("offset")?,
        },
        x: row.get("x")?,
        cfi: row.get("cfi")?,
        progress: row.get("progress")?,
    })
}
