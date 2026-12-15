use readyomu_domain::stats::{DaySeconds, advance};
use rusqlite::{OptionalExtension, TransactionBehavior, params};

use super::{Library, StoreError, now};

/// Reading of one day, all books together.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DayTotal {
    pub day: i64,
    pub seconds: u64,
    pub pages: f64,
}

/// Everything the user read of one book.
#[derive(Debug, Clone, PartialEq)]
pub struct BookPace {
    pub book_id: String,
    pub seconds: u64,
    pub advance: f64,
    pub progress: f64,
}

const ADD: &str = "INSERT INTO reading_days
        (day, book_id, seconds, pages, advance, created_at, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
    ON CONFLICT (day, book_id) DO UPDATE SET
        seconds = seconds + excluded.seconds, pages = pages + excluded.pages,
        advance = advance + excluded.advance, updated_at = excluded.updated_at";

impl Library {
    /// Adds reading time and how far the book went since the last call. `pages`
    /// is the size of the book; `parts` goes from the older day to the newer.
    pub fn add_reading(
        &self,
        book_id: &str,
        parts: &[DaySeconds],
        pages: f64,
    ) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let sql = "SELECT counted_progress, progress FROM positions WHERE book_id = ?1";
        let position = tx.query_row(sql, [book_id], |row| Ok((row.get(0)?, row.get(1)?)));
        let moved = match position.optional()? {
            Some((before, progress)) => advance(before, progress, pages),
            None => 0.0,
        };
        for (index, part) in parts.iter().enumerate() {
            // The reader only knows where it is now, so the pages go to the last day.
            let moved = if index + 1 == parts.len() { moved } else { 0.0 };
            let values = params![part.day, book_id, part.seconds, moved * pages, moved, now()];
            tx.execute(ADD, values)?;
        }
        let sql = "UPDATE positions SET counted_progress = progress WHERE book_id = ?1";
        tx.execute(sql, [book_id])?;
        Ok(tx.commit()?)
    }

    /// The days with reading, in order, including the ones of deleted books.
    pub fn reading_days(&self) -> Result<Vec<DayTotal>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT day, SUM(seconds) AS seconds, SUM(pages) AS pages
            FROM reading_days GROUP BY day ORDER BY day";
        let mut statement = conn.prepare(sql)?;
        let days = statement.query_map([], |row| {
            Ok(DayTotal {
                day: row.get("day")?,
                seconds: row.get::<_, i64>("seconds")?.unsigned_abs(),
                pages: row.get("pages")?,
            })
        })?;
        Ok(days.collect::<Result<_, _>>()?)
    }

    /// The books in the library that have reading time.
    pub fn reading_pace(&self) -> Result<Vec<BookPace>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT books.id AS book_id, SUM(reading_days.seconds) AS seconds,
                SUM(reading_days.advance) AS advance, coalesce(positions.progress, 0.0) AS progress
            FROM reading_days
            JOIN books ON books.id = reading_days.book_id AND books.removed_at IS NULL
            LEFT JOIN positions ON positions.book_id = books.id
            GROUP BY books.id ORDER BY books.id";
        let mut statement = conn.prepare(sql)?;
        let books = statement.query_map([], |row| {
            Ok(BookPace {
                book_id: row.get("book_id")?,
                seconds: row.get::<_, i64>("seconds")?.unsigned_abs(),
                advance: row.get("advance")?,
                progress: row.get("progress")?,
            })
        })?;
        Ok(books.collect::<Result<_, _>>()?)
    }
}
