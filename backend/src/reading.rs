//! Reading time: what the reader sends and what the statistics screen shows.

use readyomu_domain::{
    DomainError,
    stats::{self, UtcOffset},
};
use serde::Serialize;

use crate::library;
use crate::store::{BookPace, DayTotal, Store, StoreError};

/// The board shows 53 weeks.
const BOARD_DAYS: i64 = 53 * 7;

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// Days are counted from 1970-01-01, in the user's time zone.
#[derive(Debug, Serialize)]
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
pub fn record(store: &Store, id: &str, seconds: i64, offset: i64, now: i64) -> Result<()> {
    let seconds = stats::counted_seconds(seconds).map_err(DomainError::code)?;
    let offset = UtcOffset::from_minutes(offset).map_err(DomainError::code)?;
    let book = library::find(store, id)?;
    let chars = match book.page_count {
        Some(_) => 0,
        None => store.content.chars(&book.id).map_err(code)?,
    };
    let pages = stats::book_pages(book.page_count, chars);
    let parts = stats::split_by_day(now, seconds, offset);
    let added = store.library.add_reading(&book.id, &parts, pages);
    added.map_err(code)
}

pub fn stats(store: &Store, offset: i64, now: i64) -> Result<ReadingStats> {
    let offset = UtcOffset::from_minutes(offset).map_err(DomainError::code)?;
    let today = offset.day(now);
    let history = store.library.reading_days().map_err(code)?;
    let streaks = stats::streaks(history.iter().map(|day| (day.day, day.seconds)), today);
    let last = |days: i64| {
        let past = history.iter().filter(move |day| day.day <= today);
        past.filter(move |day| day.day > today - days)
    };
    Ok(ReadingStats {
        today,
        current_streak: streaks.current,
        longest_streak: streaks.longest,
        week_pages: last(7).fold(0.0, |pages, day| pages + day.pages),
        days: last(BOARD_DAYS).map(ReadingDay::from).collect(),
        books: estimates(store)?,
    })
}

/// Only the books with enough reading to tell.
fn estimates(store: &Store) -> Result<Vec<BookEstimate>> {
    let books = store.library.reading_pace().map_err(code)?;
    let estimate = |book: BookPace| {
        let seconds_left = stats::seconds_left(book.progress, book.seconds, book.advance)?;
        Some(BookEstimate {
            book_id: book.book_id,
            seconds_left,
        })
    };
    Ok(books.into_iter().filter_map(estimate).collect())
}

impl From<&DayTotal> for ReadingDay {
    fn from(total: &DayTotal) -> Self {
        Self {
            day: total.day,
            seconds: total.seconds,
            pages: total.pages,
        }
    }
}

fn code(error: StoreError) -> &'static str {
    error.code()
}
