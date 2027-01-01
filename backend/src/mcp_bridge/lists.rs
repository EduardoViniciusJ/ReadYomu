//! Search, highlights and notes of the open book.

use readyomu_domain::{Chapter, Location};
use readyomu_protocol::{MAX_RESPONSE_CHARS, piece};
use serde_json::{Value, json};

use super::context::{Answer, MAX_TITLE_CHARS, Reading, content};
use super::scanned;
use crate::search;
use crate::store::{Highlight, Note, Passage};

/// What an item costs beyond its text: its chapter title and the other fields.
const ITEM_OVERHEAD: usize = MAX_TITLE_CHARS + 100;
/// Most items in one answer, however short.
const MAX_ITEMS: usize = 100;

pub fn search(reading: &Reading, query: &str, cursor: Option<&str>) -> Answer<Value> {
    let found = search::search_within(reading.store, &reading.book, query, cursor)?;
    let chapters = reading.chapters()?;
    let hits: Vec<Value> = found
        .hits
        .iter()
        .map(|hit| {
            json!({
                "chapter": reading.chapter_view(&chapters, hit.locator.segment),
                "place": hit.locator,
                "snippet": hit.snippet,
            })
        })
        .collect();
    let mut answer = json!({
        "context": reading.context(),
        "bookContent": content(json!({ "hits": hits })),
        "next": found.next_cursor,
    });
    scanned::mark(reading, &mut answer, |page| {
        found.hits.iter().any(|hit| hit.locator.segment == page)
    })?;
    Ok(answer)
}

pub fn highlights(reading: &Reading, cursor: Option<u32>) -> Answer<Value> {
    let all = reading.store.library.highlights(&reading.book.id);
    let all = all.map_err(|error| error.code())?;
    let chapters = reading.chapters()?;
    let item =
        |highlight: &Highlight, room: usize| highlight_item(reading, &chapters, highlight, room);
    paged(
        reading,
        "highlights",
        all,
        cursor,
        highlight_size,
        item,
        highlight_quoted,
    )
}

fn highlight_quoted(highlight: &Highlight) -> Option<&Passage> {
    Some(&highlight.passage)
}

fn highlight_item(
    reading: &Reading,
    chapters: &[Chapter],
    highlight: &Highlight,
    room: usize,
) -> Value {
    let passage = &highlight.passage;
    let note = highlight.note.as_deref();
    let room = room_for_each(highlight, room);
    json!({
        "id": highlight.id,
        "source": highlight.source.tag(),
        "color": highlight.color.tag(),
        "quote": cut(&passage.quote, room),
        "note": note.map(|note| cut(note, room)),
        "place": passage.location,
        "chapter": reading.chapter_view(chapters, passage.location.segment),
        "orphan": highlight.orphan,
    })
}

/// A note the reader wrote: on its own, or on a highlight.
enum Written {
    Note(Note),
    Highlight(Highlight),
}

impl Written {
    /// `None` in a note of the whole book.
    fn place(&self) -> Option<Location> {
        match self {
            Self::Note(note) => note.point.as_ref().map(|point| point.location),
            Self::Highlight(highlight) => Some(highlight.passage.location),
        }
    }

    /// What it quotes of the book.
    fn quoted(&self) -> Option<&Passage> {
        match self {
            Self::Note(_) => None,
            Self::Highlight(highlight) => highlight_quoted(highlight),
        }
    }

    fn size(&self) -> usize {
        match self {
            Self::Note(note) => chars(&note.body),
            Self::Highlight(highlight) => highlight_size(highlight),
        }
    }
}

/// Every note, those of the whole book first, then in reading order.
pub fn notes(reading: &Reading, cursor: Option<u32>) -> Answer<Value> {
    let library = &reading.store.library;
    let notes = library.notes(&reading.book.id).map_err(|e| e.code())?;
    let highlights = library.highlights(&reading.book.id);
    let highlights = highlights.map_err(|error| error.code())?;
    let noted = highlights.into_iter().filter(|h| h.note.is_some());
    let mut all: Vec<Written> = notes.into_iter().map(Written::Note).collect();
    all.extend(noted.map(Written::Highlight));
    all.sort_by_key(Written::place);
    let chapters = reading.chapters()?;
    let item = |written: &Written, room: usize| written_item(reading, &chapters, written, room);
    paged(
        reading,
        "notes",
        all,
        cursor,
        Written::size,
        item,
        Written::quoted,
    )
}

fn written_item(reading: &Reading, chapters: &[Chapter], written: &Written, room: usize) -> Value {
    let place = written.place();
    let chapter = place.map(|at| reading.chapter_view(chapters, at.segment));
    match written {
        Written::Note(note) => json!({
            "kind": "note",
            "id": note.id,
            "body": cut(&note.body, room),
            "source": note.source.tag(),
            "place": place,
            "chapter": chapter,
        }),
        Written::Highlight(highlight) => {
            let room = room_for_each(highlight, room);
            json!({
                "kind": "highlight",
                "id": highlight.id,
                "source": highlight.source.tag(),
                "body": highlight.note.as_deref().map(|note| cut(note, room)),
                "quote": cut(&highlight.passage.quote, room),
                "place": place,
                "chapter": chapter,
            })
        }
    }
}

/// Characters of the quote and of its note.
fn highlight_size(highlight: &Highlight) -> usize {
    chars(&highlight.passage.quote) + highlight.note.as_deref().map_or(0, chars)
}

/// Room for the quote, and for the note: half each when both do not fit.
fn room_for_each(highlight: &Highlight, room: usize) -> usize {
    if highlight_size(highlight) > room {
        room / 2
    } else {
        room
    }
}

/// From the item `cursor` on, as many as fit in `MAX_RESPONSE_CHARS` of text.
/// One item that does not fit alone is cut to fit. `quoted`: what an item quotes of the
/// book.
pub(super) fn paged<T>(
    reading: &Reading,
    field: &str,
    items: Vec<T>,
    cursor: Option<u32>,
    size: impl Fn(&T) -> usize,
    item: impl Fn(&T, usize) -> Value,
    quoted: impl Fn(&T) -> Option<&Passage>,
) -> Answer<Value> {
    let start = cursor.unwrap_or(0) as usize;
    let (mut page, mut used, mut next) = (Vec::new(), 0, None);
    for (index, value) in items.iter().enumerate().skip(start) {
        let cost = size(value) + ITEM_OVERHEAD;
        let full = used + cost > MAX_RESPONSE_CHARS || page.len() == MAX_ITEMS;
        if !page.is_empty() && full {
            next = Some(index);
            break;
        }
        page.push(item(value, MAX_RESPONSE_CHARS));
        used += cost;
    }
    let shown = items.iter().skip(start).take(page.len());
    let mut answer = json!({
        "context": reading.context(),
        "bookId": reading.book.id,
        "bookContent": content(json!({ field: page })),
        "next": next,
    });
    scanned::mark_quotes(reading, &mut answer, shown.filter_map(quoted))?;
    Ok(answer)
}

fn chars(text: &str) -> usize {
    text.chars().count()
}

pub(super) fn cut(text: &str, max: usize) -> &str {
    piece(text, 0, max).text
}
