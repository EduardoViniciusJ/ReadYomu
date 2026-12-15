//! Reading time: what the reader sends and what the statistics screen shows.

use serde::Serialize;

use crate::store::Store;

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// Days are counted from 1970-01-01, in the user's time zone.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingStats {
    today: i64,
    current_streak: u32,
    longest_streak: u32,
    week_pages: f64,
    days: Vec<ReadingDay>,
    books: Vec<BookEstimate>,
}

#[derive(Debug, Serialize)]
struct ReadingDay {
    day: i64,
    seconds: u64,
    pages: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BookEstimate {
    book_id: String,
    seconds_left: u64,
}

/// Counts `seconds` of reading that end at `now` (UTC milliseconds).
pub fn record(_: &Store, _id: &str, _seconds: i64, _offset: i64, _now: i64) -> Result<()> {
    Ok(())
}

pub fn stats(_: &Store, _offset: i64, _now: i64) -> Result<ReadingStats> {
    Ok(ReadingStats::default())
}
