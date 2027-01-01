//! What the user read in the last session, with its text.

use std::hash::{DefaultHasher, Hash, Hasher};

use readyomu_domain::{Location, PDF_PAGE_END, ReadPassage, ReadSession, last_session};
use readyomu_protocol::{MAX_RESPONSE_CHARS, piece};
use serde_json::{Value, json};

use super::context::{Answer, Reading, content};
use super::scanned::BookText;
use crate::current_book::Span;
use crate::store::now;

/// The book was not read since the app keeps the sessions, or only opened.
const NO_SESSION: &str = "no_session_recorded";
/// The text is not the one the cursor was cut from: going on would repeat or skip some.
const CHANGED: &str = "session_changed";
const MINUTE: i64 = 60 * 1000;

/// In pieces of at most `MAX_RESPONSE_CHARS`; the rest comes in every piece.
pub fn read(reading: &Reading, cursor: Option<&str>) -> Answer<Value> {
    let passages = reading.store.library.passages(&reading.book.id);
    let passages = passages.map_err(|error| error.code())?;
    let at = now();
    let mut session = last_session(&passages, at).ok_or(NO_SESSION)?;
    let last = *session.passages.last().ok_or(NO_SESSION)?;
    if reading.is_pdf() {
        whole_pages(&mut session);
    }
    let chapters = reading.chapters()?;
    let (mut texts, mut places) = (Vec::new(), Vec::new());
    for (start, end) in session.parts() {
        texts.extend(reading.whole_text(Span { start, end })?);
        places.push(json!({
            "chapter": reading.chapter_view(&chapters, start.segment),
            "lastChapter": reading.chapter_view(&chapters, end.segment),
            "start": start,
            "end": end,
        }));
    }
    let text = BookText::join(texts);
    let mark = mark(&text.text);
    let start = match cursor {
        Some(cursor) => place(cursor, &mark).ok_or(CHANGED)?,
        None => 0,
    };
    let piece = piece(&text.text, start, MAX_RESPONSE_CHARS);
    let mut answer = json!({
        "context": reading.context(),
        "bookId": reading.book.id,
        "session": {
            "current": session.current,
            "endedMinutesAgo": (at - last.ended_at).max(0) / MINUTE,
        },
        "bookContent": content(json!({
            "passages": places,
            "stoppedIn": reading.chapter_view(&chapters, last.end.segment),
            "text": piece.text,
        })),
        "next": piece.next.map(|next| format!("{mark}-{next}")),
    });
    text.mark(reading, &mut answer, start, piece.text)?;
    Ok(answer)
}

/// Tells the text of one session from another, or from the same one after more reading.
fn mark(text: &str) -> String {
    let mut hasher = DefaultHasher::new();
    text.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// The character where `cursor` goes on, if it was cut from the text of `mark`.
fn place(cursor: &str, mark: &str) -> Option<usize> {
    let (of, start) = cursor.split_once('-')?;
    (of == mark).then(|| start.parse().ok()).flatten()
}

/// The text of a PDF comes in whole pages: two passages on one page are one part.
fn whole_pages(session: &mut ReadSession) {
    let whole = |passage: &ReadPassage| ReadPassage {
        start: Location {
            offset: 0,
            ..passage.start
        },
        end: Location {
            offset: PDF_PAGE_END,
            ..passage.end
        },
        ..*passage
    };
    session.passages = session.passages.iter().map(whole).collect();
}
