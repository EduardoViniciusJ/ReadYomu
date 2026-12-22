//! Where the reader is, the page on screen, the selection and whole chapters.

use readyomu_domain::{Location, PDF_PAGE_END};
use readyomu_protocol::{MAX_RESPONSE_CHARS, piece};
use serde_json::{Value, json};

use super::context::{Answer, Reading, content, join};
use crate::current_book::Span;

/// Nothing is selected in the reader.
const NO_SELECTION: &str = "no_selection";
/// No chapter has this number.
const CHAPTER_NOT_FOUND: &str = "chapter_not_found";
/// Chapters listed by `get_current_position`, and characters of each title.
const MAX_LISTED_CHAPTERS: usize = 150;
const MAX_TITLE_CHARS: usize = 100;
/// Before the reader says what it shows: this much text from where it stopped.
const DEFAULT_PAGE_UNITS: u32 = 2_000;

pub fn position(reading: &Reading) -> Answer<Value> {
    let chapters = reading.chapters()?;
    let here = reading.here();
    let listed: Vec<Value> = chapters
        .iter()
        .enumerate()
        .take(MAX_LISTED_CHAPTERS)
        .map(|(index, chapter)| short_title(reading.chapter_entry(index, chapter)))
        .collect();
    Ok(json!({
        "context": reading.context(),
        "book": { "id": reading.book.id, "title": reading.book.title },
        "progress": reading.book.progress,
        "read": reading.read(),
        "noSpoiler": reading.reach.limit().is_some(),
        "page": reading.is_pdf().then_some(here.segment + 1),
        "chapter": short_title(reading.chapter_view(&chapters, here.segment)),
        "chapterCount": chapters.len(),
        "chapters": listed,
    }))
}

fn short_title(mut entry: Value) -> Value {
    if let Some(title) = entry["title"].as_str() {
        entry["title"] = title
            .chars()
            .take(MAX_TITLE_CHARS)
            .collect::<String>()
            .into();
    }
    entry
}

/// The text on screen, in pieces of at most `MAX_RESPONSE_CHARS`.
pub fn page(reading: &Reading, cursor: Option<u32>) -> Answer<Value> {
    let span = reading.open.view.unwrap_or_else(|| default_page(reading));
    reading.check(span.start)?;
    let text = reading.span_text(span)?;
    let chapters = reading.chapters()?;
    let chapter = reading.chapter_view(&chapters, span.start.segment);
    Ok(with_piece(
        reading,
        &text,
        cursor,
        json!({ "chapter": chapter }),
    ))
}

/// Where the reading stopped, when the reader has not said what it shows.
fn default_page(reading: &Reading) -> Span {
    let start = reading.here();
    let end = match reading.is_pdf() {
        true => Location {
            segment: start.segment,
            offset: PDF_PAGE_END,
        },
        false => Location {
            segment: start.segment,
            offset: start.offset.saturating_add(DEFAULT_PAGE_UNITS),
        },
    };
    Span { start, end }
}

/// The selected text. In an EPUB or TXT it comes from the book itself; only a
/// PDF uses what the window saw.
pub fn selection(reading: &Reading) -> Answer<Value> {
    let selected = reading.open.selection.as_ref().ok_or(NO_SELECTION)?;
    reading.check(selected.span.end)?;
    let text = match reading.is_pdf() {
        true => selected.text.clone(),
        false => reading.span_text(selected.span)?,
    };
    let text = piece(&text, 0, MAX_RESPONSE_CHARS).text;
    Ok(json!({
        "context": reading.context(),
        "place": { "start": selected.span.start, "end": selected.span.end },
        "bookContent": content("text", text.into()),
    }))
}

/// A chapter by its number from 1, or the one being read.
pub fn chapter(reading: &Reading, number: Option<u32>, cursor: Option<u32>) -> Answer<Value> {
    let chapters = reading.chapters()?;
    let index = match number {
        Some(number) => number.checked_sub(1).map(|index| index as usize),
        None => readyomu_domain::chapter_of(&chapters, reading.here().segment).or(Some(0)),
    };
    let index = index.filter(|index| *index < chapters.len());
    let chapter = &chapters[index.ok_or(CHAPTER_NOT_FOUND)?];
    reading.check(Location {
        segment: chapter.first,
        offset: 0,
    })?;
    let parts = (chapter.first..chapter.end).map(|segment| reading.segment(segment));
    let text = join(parts.collect::<Answer<Vec<_>>>()?);
    let entry = reading.chapter_entry(index.unwrap_or_default(), chapter);
    Ok(with_piece(
        reading,
        &text,
        cursor,
        json!({ "chapter": short_title(entry) }),
    ))
}

/// Adds the context, a piece of `text` from `cursor` and where the next one starts.
fn with_piece(reading: &Reading, text: &str, cursor: Option<u32>, mut answer: Value) -> Value {
    let piece = piece(text, cursor.unwrap_or(0) as usize, MAX_RESPONSE_CHARS);
    answer["context"] = reading.context().into();
    answer["bookContent"] = content("text", piece.text.into());
    answer["next"] = piece.next.into();
    answer
}
