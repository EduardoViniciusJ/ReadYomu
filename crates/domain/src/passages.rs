//! What the user read in each session, as places of the book: from where to where, and
//! when. A session ends after a while without reading.

use crate::{Arrival, BookFormat, Location, Visible};

/// Longest time without reading inside one session, in milliseconds.
pub const SESSION_GAP_MS: i64 = 30 * 60 * 1000;
/// Passages kept of one book; the oldest go first.
pub const MAX_PASSAGES: usize = 50;

/// A part of the book read in sequence. Times are UTC milliseconds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ReadPassage {
    pub start: Location,
    pub end: Location,
    pub started_at: i64,
    pub ended_at: i64,
    /// The user went past the first screen. Without it, it was only a look.
    pub advanced: bool,
    /// Where the first screen ends, while it is only a look.
    pub look_end: Option<Location>,
}

/// What a step of the reading does to the passages of the book.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PassageStep {
    /// The last one becomes this.
    Extend(ReadPassage),
    /// Another one starts.
    Start(ReadPassage),
}

/// Pages of a PDF that one scroll may skip. More than that is dragging the scroll bar.
const MAX_SKIPPED_PAGES: u32 = 2;
/// Text between two screens in sequence of an EPUB or TXT: spaces, or a line cut in half.
const MAX_SKIPPED_TEXT: u32 = 100;

/// `last` is the newest passage of the book. It goes on while the user reads in
/// sequence, forwards or backwards; a jump or a long time away starts another one.
pub fn follow(last: Option<ReadPassage>, now: Visible, at: i64, format: BookFormat) -> PassageStep {
    match last.filter(|last| goes_on(last, now, at, format)) {
        Some(last) => PassageStep::Extend(extend(last, now, at)),
        None => PassageStep::Start(ReadPassage {
            start: now.start,
            end: now.end,
            started_at: at,
            ended_at: at,
            advanced: false,
            look_end: Some(now.end),
        }),
    }
}

fn extend(last: ReadPassage, now: Visible, at: i64) -> ReadPassage {
    // Letters or a window of another size cut the pages again, and the start moves a little:
    // only text past the first screen tells reading from that.
    let look_end = last.look_end.unwrap_or(last.end);
    let advanced = last.advanced || (now.start > last.start && now.start >= look_end);
    let look_end = match now.start <= last.start {
        true => look_end.max(now.end),
        false => look_end,
    };
    ReadPassage {
        start: last.start.min(now.start),
        end: last.end.max(now.end),
        look_end: (!advanced).then_some(look_end),
        started_at: last.started_at,
        // The clock of the computer may have gone back.
        ended_at: last.ended_at.max(at),
        advanced,
    }
}

fn goes_on(last: &ReadPassage, now: Visible, at: i64, format: BookFormat) -> bool {
    let touches = match format {
        BookFormat::Pdf => near_page,
        BookFormat::Epub | BookFormat::Txt => near_text,
    };
    // Far away in either direction, the user dragged the scroll bar.
    let near = touches(last.end, now.start) && touches(now.end, last.start);
    now.arrival == Arrival::Reading && near && in_session(last.ended_at, at)
}

/// Whether what starts at `start` goes on from `end`, or is before it.
const fn near_page(end: Location, start: Location) -> bool {
    start.segment.saturating_sub(end.segment) <= MAX_SKIPPED_PAGES
}

fn near_text(end: Location, start: Location) -> bool {
    let skipped = match start.segment.saturating_sub(end.segment) {
        0 if start <= end => 0,
        0 => start.offset - end.offset,
        // The rest of the chapter before is not known here; its start is.
        1 => start.offset,
        _ => return false,
    };
    skipped <= MAX_SKIPPED_TEXT
}

/// Whether something at `at` is in the session whose last reading was at `ended_at`.
const fn in_session(ended_at: i64, at: i64) -> bool {
    at.saturating_sub(ended_at) <= SESSION_GAP_MS
}

/// A session with reading: from the oldest passage to the newest.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReadSession {
    pub passages: Vec<ReadPassage>,
    /// It has not ended.
    pub current: bool,
}

impl ReadSession {
    /// The places read, in the order of the book, each part once.
    pub fn parts(&self) -> Vec<(Location, Location)> {
        let mut read: Vec<_> = self.passages.iter().map(|p| (p.start, p.end)).collect();
        read.sort_unstable();
        let mut parts: Vec<(Location, Location)> = Vec::new();
        for (start, end) in read {
            match parts.last_mut() {
                Some(last) if start <= last.1 => last.1 = last.1.max(end),
                _ => parts.push((start, end)),
            }
        }
        parts
    }
}

/// The session before the one going on; that one when there is no other. `passages`
/// goes from the oldest to the newest. `None` if nothing was read.
pub fn last_session(passages: &[ReadPassage], at: i64) -> Option<ReadSession> {
    let mut before = None;
    let mut newest: Vec<ReadPassage> = Vec::new();
    for passage in passages.iter().filter(|passage| passage.advanced) {
        let ended_at = newest.last().map(|last| last.ended_at);
        if ended_at.is_some_and(|ended_at| !in_session(ended_at, passage.started_at)) {
            before = Some(std::mem::take(&mut newest));
        }
        newest.push(*passage);
    }
    let current = in_session(newest.last()?.ended_at, at);
    Some(match before {
        Some(passages) if current => ReadSession {
            passages,
            current: false,
        },
        _ => ReadSession {
            passages: newest,
            current,
        },
    })
}

/// Which of `passages`, from the oldest to the newest, to forget so that `MAX_PASSAGES` stay.
/// The oldest go first, but the session before this one is the recap: the passages of today
/// go before it, except the newest.
pub fn surplus(passages: &[ReadPassage]) -> Vec<usize> {
    let mut left = passages.len().saturating_sub(MAX_PASSAGES);
    let Some(newest) = passages.len().checked_sub(1).filter(|_| left > 0) else {
        return Vec::new();
    };
    let starts_session =
        |at: &usize| !in_session(passages[at - 1].ended_at, passages[*at].started_at);
    let current = (1..=newest).rev().find(starts_session).unwrap_or(0);
    let before = (1..current).rev().find(starts_session).unwrap_or(0);
    let order = (0..before).chain(current..newest).chain(before..current);
    let forgotten = order.take_while(|_| {
        let more = left > 0;
        left = left.saturating_sub(1);
        more
    });
    forgotten.collect()
}

#[cfg(test)]
mod tests;
