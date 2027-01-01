//! Where the reader is, the page on screen, the selection and whole chapters.
//! Titles come from the book too, so they travel inside `bookContent`.

use readyomu_domain::{Location, PDF_PAGE_END, chapter_of};
use readyomu_protocol::{MAX_RESPONSE_CHARS, piece};
use serde_json::{Value, json};

use super::context::{Answer, Reading, content, short};
use super::scanned::{self, BookText};
use crate::current_book::Span;

/// Nothing is selected in the reader.
pub const NO_SELECTION: &str = "no_selection";
/// No chapter has this number.
pub const CHAPTER_NOT_FOUND: &str = "chapter_not_found";
/// Chapters listed by `get_current_position`.
const MAX_LISTED_CHAPTERS: usize = 150;
/// Before the reader says what it shows: this much text from where it stopped.
const DEFAULT_PAGE_UNITS: u32 = 2_000;

pub fn position(reading: &Reading) -> Answer<Value> {
    let chapters = reading.chapters()?;
    let here = reading.here();
    let listed: Vec<Value> = chapters
        .iter()
        .enumerate()
        .take(MAX_LISTED_CHAPTERS)
        .map(|(index, chapter)| reading.chapter_entry(index, chapter))
        .collect();
    let titles = json!({
        "book": { "id": reading.book.id, "title": short(&reading.book.title) },
        "chapter": reading.chapter_view(&chapters, here.segment),
        "chapters": listed,
    });
    Ok(json!({
        "context": reading.context(),
        "progress": reading.book.progress,
        "read": reading.read(),
        "page": reading.is_pdf().then_some(here.segment + 1),
        "chapterCount": chapters.len(),
        "bookContent": content(titles),
    }))
}

/// The text on screen, in pieces of at most `MAX_RESPONSE_CHARS`. `truncated`: it
/// covers more parts of the book than one page may.
pub fn page(reading: &Reading, cursor: Option<u32>) -> Answer<Value> {
    let span = reading.open.view.unwrap_or_else(|| default_page(reading));
    let (text, truncated) = reading.span_text(span)?;
    let chapters = reading.chapters()?;
    let chapter = reading.chapter_view(&chapters, span.start.segment);
    let mut answer = with_piece(reading, &text, cursor, chapter)?;
    answer["truncated"] = truncated.into();
    Ok(answer)
}

/// Where the reading stopped, when the reader has not said what it shows.
fn default_page(reading: &Reading) -> Span {
    let start = reading.here();
    let offset = match reading.is_pdf() {
        true => PDF_PAGE_END,
        false => start.offset.saturating_add(DEFAULT_PAGE_UNITS),
    };
    let end = Location {
        segment: start.segment,
        offset,
    };
    Span { start, end }
}

/// The selected text. In an EPUB or TXT it comes from the book itself; only a
/// PDF uses what the window saw. `truncated`: this is only its beginning.
pub fn selection(reading: &Reading) -> Answer<Value> {
    let selected = reading.open.selection.as_ref().ok_or(NO_SELECTION)?;
    let Span { start: first, end } = selected.span;
    let (text, cut) = match reading.is_pdf() {
        true => (selected.text.clone(), selected.truncated),
        false => {
            let (text, cut) = reading.span_text(selected.span)?;
            (text.text, cut)
        }
    };
    let start = piece(&text, 0, MAX_RESPONSE_CHARS);
    let mut answer = json!({
        "context": reading.context(),
        "bookId": reading.book.id,
        "place": { "start": first, "end": end },
        "bookContent": content(json!({ "text": start.text })),
        "truncated": cut || start.next.is_some(),
    });
    let pages = first.segment..=end.segment;
    scanned::mark(reading, &mut answer, |page| pages.contains(&page))?;
    Ok(answer)
}

/// A chapter by its number from 1, or the one being read.
pub fn chapter(reading: &Reading, number: Option<u32>, cursor: Option<u32>) -> Answer<Value> {
    let chapters = reading.chapters()?;
    let index = match number {
        Some(number) => number.checked_sub(1).map(|index| index as usize),
        None => chapter_of(&chapters, reading.here().segment).or(Some(0)),
    };
    let index = index.filter(|index| *index < chapters.len());
    let index = index.ok_or(CHAPTER_NOT_FOUND)?;
    let chapter = &chapters[index];
    let part = |segment| Ok((segment, reading.segment(segment)?));
    let parts = (chapter.first..chapter.end).map(part);
    let text = BookText::join(parts.collect::<Answer<Vec<_>>>()?);
    let entry = reading.chapter_entry(index, chapter);
    with_piece(reading, &text, cursor, entry)
}

/// The context, a piece of `text` from `cursor`, its chapter and where the next
/// piece starts.
fn with_piece(
    reading: &Reading,
    text: &BookText,
    cursor: Option<u32>,
    chapter: Value,
) -> Answer<Value> {
    let start = cursor.unwrap_or(0) as usize;
    let piece = piece(&text.text, start, MAX_RESPONSE_CHARS);
    let mut answer = json!({
        "context": reading.context(),
        "bookContent": content(json!({ "chapter": chapter, "text": piece.text })),
        "next": piece.next,
    });
    text.mark(reading, &mut answer, start, piece.text)?;
    Ok(answer)
}
