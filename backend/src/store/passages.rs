//! The passages the user read of each book, for the recap of the last session.

use readyomu_domain::{BookFormat, Location, PassageStep, ReadPassage, Visible, follow, surplus};
use rusqlite::{OptionalExtension, Row, Transaction, params};

use super::{Library, StoreError, now};

const EXTEND: &str = "UPDATE reading_passages SET start_segment = ?2, start_offset = ?3,
        end_segment = ?4, end_offset = ?5, advanced = ?6, started_at = ?7, ended_at = ?8,
        look_segment = ?9, look_offset = ?10
    WHERE id = ?1";
const START: &str = "INSERT INTO reading_passages (book_id, start_segment, start_offset,
        end_segment, end_offset, advanced, started_at, ended_at, look_segment, look_offset)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)";

impl Library {
    /// The reader shows `shown` now: the last passage of the book goes on, or another
    /// one starts.
    pub fn follow_reading(
        &self,
        book_id: &str,
        shown: Visible,
        format: BookFormat,
    ) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let sql = "SELECT * FROM reading_passages WHERE book_id = ?1 ORDER BY id DESC LIMIT 1";
        let newest = tx.query_row(sql, [book_id], |row| Ok((row.get("id")?, read(row)?)));
        let newest: Option<(i64, ReadPassage)> = newest.optional()?;
        let last = newest.map(|(_, passage)| passage);
        match (follow(last, shown, now(), format), newest) {
            (PassageStep::Extend(passage), Some((id, _))) => {
                write(&tx, EXTEND, &id, &passage)?;
            }
            (PassageStep::Extend(passage) | PassageStep::Start(passage), _) => {
                // What was only looked at is of no use once the user is elsewhere.
                let sql = "DELETE FROM reading_passages WHERE book_id = ?1 AND advanced = 0";
                tx.execute(sql, [book_id])?;
                write(&tx, START, &book_id, &passage)?;
                forget_old(&tx, book_id)?;
            }
        }
        Ok(tx.commit()?)
    }

    /// From the oldest to the newest.
    pub fn passages(&self, book_id: &str) -> Result<Vec<ReadPassage>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT * FROM reading_passages WHERE book_id = ?1 ORDER BY id";
        let mut statement = conn.prepare(sql)?;
        let passages = statement.query_map([book_id], read)?;
        Ok(passages.collect::<Result<_, _>>()?)
    }
}

/// `key` is the first value of the statement: the row, or the book.
fn write(
    tx: &Transaction,
    sql: &str,
    key: &dyn rusqlite::ToSql,
    passage: &ReadPassage,
) -> Result<(), StoreError> {
    let values = params![
        key,
        passage.start.segment,
        passage.start.offset,
        passage.end.segment,
        passage.end.offset,
        passage.advanced,
        passage.started_at,
        passage.ended_at,
        passage.look_end.map(|end| end.segment),
        passage.look_end.map(|end| end.offset),
    ];
    tx.execute(sql, values)?;
    Ok(())
}

fn forget_old(tx: &Transaction, book_id: &str) -> Result<(), StoreError> {
    let mut statement =
        tx.prepare("SELECT * FROM reading_passages WHERE book_id = ?1 ORDER BY id")?;
    let kept = statement.query_map([book_id], |row| Ok((row.get::<_, i64>("id")?, read(row)?)))?;
    let (ids, passages): (Vec<i64>, Vec<_>) =
        kept.collect::<Result<Vec<_>, _>>()?.into_iter().unzip();
    for at in surplus(&passages) {
        tx.execute("DELETE FROM reading_passages WHERE id = ?1", [ids[at]])?;
    }
    Ok(())
}

fn read(row: &Row) -> rusqlite::Result<ReadPassage> {
    let look: (Option<u32>, Option<u32>) = (row.get("look_segment")?, row.get("look_offset")?);
    Ok(ReadPassage {
        look_end: look
            .0
            .zip(look.1)
            .map(|(segment, offset)| Location { segment, offset }),
        start: Location {
            segment: row.get("start_segment")?,
            offset: row.get("start_offset")?,
        },
        end: Location {
            segment: row.get("end_segment")?,
            offset: row.get("end_offset")?,
        },
        started_at: row.get("started_at")?,
        ended_at: row.get("ended_at")?,
        advanced: row.get("advanced")?,
    })
}
