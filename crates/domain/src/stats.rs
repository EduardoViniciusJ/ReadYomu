//! Reading time: which local day it belongs to, streaks, pages and the time left.

use crate::DomainError;

/// The interface sends the time about every 30 s. More than this in one go means
/// a suspended computer or a bug, so the rest is dropped.
pub const MAX_SECONDS_PER_SEND: u32 = 60;
/// A day with less reading than this is not a day of reading.
pub const MIN_DAY_SECONDS: u64 = 60;
/// Going further than this between two sends is a jump, not reading.
pub const MAX_PAGES_PER_SEND: f64 = 5.0;
/// An EPUB or a TXT has no pages of its own.
pub const CHARS_PER_PAGE: f64 = 1_500.0;
/// Before this, the pace in a book says nothing.
pub const MIN_PACE_SECONDS: u64 = 10 * 60;

const MAX_GOAL_MINUTES: i64 = 24 * 60;
const DAY_MS: i64 = 24 * 60 * 60 * 1_000;
/// The offsets in use in the world, from UTC-12 to UTC+14.
const OFFSETS: std::ops::RangeInclusive<i64> = -12 * 60..=14 * 60;

/// Minutes to add to UTC to get the local time: -180 in Brasília, 540 in Tokyo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UtcOffset(i64);

impl UtcOffset {
    pub fn from_minutes(minutes: i64) -> Result<Self, DomainError> {
        if OFFSETS.contains(&minutes) {
            Ok(Self(minutes))
        } else {
            Err(DomainError::InvalidValue)
        }
    }

    /// The local day of a moment in UTC milliseconds, counted from 1970-01-01.
    pub fn day(self, utc_ms: i64) -> i64 {
        self.local(utc_ms).div_euclid(DAY_MS)
    }

    fn local(self, utc_ms: i64) -> i64 {
        utc_ms.saturating_add(self.0 * 60_000)
    }
}

/// Seconds of reading inside one local day.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DaySeconds {
    pub day: i64,
    pub seconds: u32,
}

/// How much of one send counts.
pub fn counted_seconds(seconds: i64) -> Result<u32, DomainError> {
    match u32::try_from(seconds.min(MAX_SECONDS_PER_SEND.into())) {
        Ok(seconds) if seconds > 0 => Ok(seconds),
        _ => Err(DomainError::InvalidValue),
    }
}

/// Puts `seconds` of reading that end at `end_ms` in their local days.
pub fn split_by_day(end_ms: i64, seconds: u32, offset: UtcOffset) -> Vec<DaySeconds> {
    let today = offset.day(end_ms);
    let since_midnight = offset.local(end_ms).rem_euclid(DAY_MS) / 1_000;
    let in_today = seconds.min(since_midnight as u32);
    let parts = [(today - 1, seconds - in_today), (today, in_today)];
    parts
        .into_iter()
        .filter(|(_, seconds)| *seconds > 0)
        .map(|(day, seconds)| DaySeconds { day, seconds })
        .collect()
}

/// Days in a row with reading.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Streaks {
    /// Ends today or, while today has no reading yet, yesterday.
    pub current: u32,
    pub longest: u32,
}

/// `days` has the total of each day, in order. Days after `today` (the clock was
/// wrong, or the user flew west) do not count.
pub fn streaks(days: impl IntoIterator<Item = (i64, u64)>, today: i64) -> Streaks {
    let mut longest = 0;
    let mut run = 0;
    let mut last = None;
    for (day, seconds) in days {
        if day > today || seconds < MIN_DAY_SECONDS {
            continue;
        }
        run = if last == Some(day - 1) { run + 1 } else { 1 };
        longest = longest.max(run);
        last = Some(day);
    }
    let alive = last.is_some_and(|day| day >= today - 1);
    Streaks {
        current: if alive { run } else { 0 },
        longest,
    }
}

/// Pages of a book: its own (PDF) or its text in standard pages.
pub fn book_pages(page_count: Option<u32>, chars: u64) -> f64 {
    let pages = page_count.map_or(chars as f64 / CHARS_PER_PAGE, f64::from);
    pages.max(1.0)
}

/// The part of the book read since the last send, from 0 to 1. `before` is `None`
/// on the first send, which only marks where the reading starts.
pub fn advance(before: Option<f64>, now: f64, pages: f64) -> f64 {
    // Progress is a fraction, so a move of exactly the limit may come out a hair above.
    const ROUNDING: f64 = 1e-6;
    let moved = before.map_or(0.0, |before| now - before);
    if moved > 0.0 && moved * pages <= MAX_PAGES_PER_SEND + ROUNDING {
        moved
    } else {
        0.0
    }
}

/// Time to finish the book at the user's pace in it: `seconds` took the user
/// through `advance` of it. `None` while there is too little to tell.
pub fn seconds_left(progress: f64, seconds: u64, advance: f64) -> Option<u64> {
    if seconds < MIN_PACE_SECONDS || advance <= 0.0 || progress >= 1.0 {
        return None;
    }
    Some(((1.0 - progress) * seconds as f64 / advance).round() as u64)
}

/// Minutes a day; `None` turns the goal off.
pub fn daily_goal(minutes: Option<i64>) -> Result<Option<u16>, DomainError> {
    let checked = |minutes| match u16::try_from(minutes) {
        Ok(valid) if (1..=MAX_GOAL_MINUTES).contains(&minutes) => Ok(valid),
        _ => Err(DomainError::InvalidDailyGoal),
    };
    minutes.map(checked).transpose()
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOUR: i64 = 3_600_000;
    const DAY: i64 = 24 * HOUR;

    fn offset(minutes: i64) -> UtcOffset {
        UtcOffset::from_minutes(minutes).unwrap()
    }

    fn in_days(end_ms: i64, seconds: u32, minutes: i64) -> Vec<(i64, u32)> {
        let parts = split_by_day(end_ms, seconds, offset(minutes));
        parts.iter().map(|part| (part.day, part.seconds)).collect()
    }

    fn streaks_of(days: &[i64], today: i64) -> (u32, u32) {
        let streaks = streaks(days.iter().map(|day| (*day, MIN_DAY_SECONDS)), today);
        (streaks.current, streaks.longest)
    }

    #[test]
    fn the_day_is_the_local_one() {
        // Day 10, 01:00 UTC: still day 9 in Brasília, 10:00 in Tokyo.
        let moment = 10 * DAY + HOUR;
        assert_eq!(offset(0).day(moment), 10);
        assert_eq!(offset(-180).day(moment), 9);
        assert_eq!(offset(540).day(moment), 10);
        // Day 10, 20:00 UTC: already day 11 in Tokyo.
        assert_eq!(offset(540).day(10 * DAY + 20 * HOUR), 11);
        assert_eq!(offset(0).day(-1), -1, "a clock before 1970");
    }

    #[test]
    fn only_real_offsets_are_accepted() {
        for minutes in [-720, -180, 0, 345, 840] {
            assert!(UtcOffset::from_minutes(minutes).is_ok(), "{minutes}");
        }
        for minutes in [-721, 841, i64::MIN, i64::MAX] {
            let refused = UtcOffset::from_minutes(minutes);
            assert_eq!(refused, Err(DomainError::InvalidValue), "{minutes}");
        }
    }

    #[test]
    fn one_send_never_counts_more_than_its_limit() {
        assert_eq!(counted_seconds(1), Ok(1));
        assert_eq!(counted_seconds(60), Ok(60));
        assert_eq!(counted_seconds(8 * 3_600), Ok(60), "a suspended computer");
        assert_eq!(counted_seconds(i64::MAX), Ok(60));
        for seconds in [0, -1, i64::MIN] {
            assert_eq!(counted_seconds(seconds), Err(DomainError::InvalidValue));
        }
    }

    #[test]
    fn reading_past_midnight_is_split_between_the_two_days() {
        // 00:00:10 in Brasília is 03:00:10 UTC.
        let end = 10 * DAY + 3 * HOUR + 10_000;
        assert_eq!(in_days(end, 30, -180), [(9, 20), (10, 10)]);
        assert_eq!(in_days(end, 10, -180), [(10, 10)], "began at midnight");
        assert_eq!(in_days(end, 30, 0), [(10, 30)]);
        let midnight = 10 * DAY;
        assert_eq!(in_days(midnight, 30, 0), [(9, 30)], "ended at midnight");
        assert_eq!(in_days(midnight + 400, 30, 0), [(9, 30)], "nothing is lost");
    }

    #[test]
    fn the_streak_ends_today_or_yesterday() {
        assert_eq!(streaks_of(&[], 10), (0, 0));
        assert_eq!(streaks_of(&[10], 10), (1, 1));
        assert_eq!(streaks_of(&[8, 9, 10], 10), (3, 3));
        assert_eq!(streaks_of(&[8, 9], 10), (2, 2), "today is not over");
        assert_eq!(streaks_of(&[7, 8], 10), (0, 2), "a day without reading");
    }

    #[test]
    fn the_longest_streak_looks_at_the_whole_history() {
        assert_eq!(streaks_of(&[1, 2, 3, 4, 900, 901], 901), (2, 4));
        assert_eq!(streaks_of(&[1, 3, 5], 5), (1, 1));
    }

    #[test]
    fn days_after_today_do_not_count() {
        assert_eq!(streaks_of(&[9, 10, 11, 12], 10), (2, 2));
        assert_eq!(streaks_of(&[11], 10), (0, 0));
    }

    #[test]
    fn a_day_needs_a_minute_of_reading() {
        let days = [(8, 600), (9, 59), (10, 60)];
        let expected = Streaks {
            current: 1,
            longest: 1,
        };
        assert_eq!(streaks(days, 10), expected);
    }

    #[test]
    fn books_without_pages_use_the_standard_page() {
        assert_eq!(book_pages(Some(200), 999_999), 200.0);
        assert_eq!(book_pages(None, 150_000), 100.0);
        assert_eq!(book_pages(None, 10), 1.0, "never less than one page");
        assert_eq!(book_pages(Some(0), 0), 1.0);
    }

    #[test]
    fn only_reading_forward_advances() {
        let close = |a: f64, b: f64| (a - b).abs() < 1e-9;
        assert!(close(advance(Some(0.50), 0.52, 100.0), 0.02));
        assert!(close(advance(Some(0.50), 0.55, 100.0), 0.05), "the limit");
        assert_eq!(advance(Some(0.50), 0.56, 100.0), 0.0, "a jump");
        assert_eq!(advance(Some(0.50), 0.40, 100.0), 0.0, "going back");
        assert_eq!(advance(Some(0.50), 0.50, 100.0), 0.0);
        assert_eq!(advance(None, 0.02, 100.0), 0.0, "the first send");
    }

    #[test]
    fn the_time_left_follows_the_pace_in_the_book() {
        // 20 min for a tenth of the book; half of it is left.
        assert_eq!(seconds_left(0.5, 1_200, 0.1), Some(6_000));
        assert_eq!(seconds_left(0.5, 599, 0.1), None, "under 10 minutes");
        assert_eq!(seconds_left(0.5, 600, 0.1), Some(3_000));
        assert_eq!(seconds_left(0.5, 1_200, 0.0), None, "did not move");
        assert_eq!(seconds_left(1.0, 1_200, 0.1), None, "finished");
    }

    #[test]
    fn the_daily_goal_is_off_or_fits_in_a_day() {
        assert_eq!(daily_goal(None), Ok(None));
        assert_eq!(daily_goal(Some(1)), Ok(Some(1)));
        assert_eq!(daily_goal(Some(1_440)), Ok(Some(1_440)));
        for minutes in [0, -5, 1_441, i64::MAX] {
            let refused = daily_goal(Some(minutes));
            assert_eq!(refused, Err(DomainError::InvalidDailyGoal), "{minutes}");
        }
    }

    #[test]
    fn error_codes_are_stable() {
        assert_eq!(DomainError::InvalidValue.code(), "invalid_value");
        assert_eq!(DomainError::InvalidDailyGoal.code(), "invalid_daily_goal");
    }
}
