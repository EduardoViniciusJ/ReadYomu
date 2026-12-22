//! Search, highlights and notes of the open book, without what the mode hides.

use std::collections::{HashMap, hash_map::Entry};

use readyomu_domain::{Chapter, highlight_end};
use readyomu_protocol::{MAX_RESPONSE_CHARS, piece};
use serde_json::{Value, json};

use super::context::{Answer, MAX_TITLE_CHARS, Reading, content};
use crate::search;
use crate::store::{Highlight, Note};

/// What an item costs beyond its text: its chapter title and the other fields.
const ITEM_OVERHEAD: usize = MAX_TITLE_CHARS + 100;
/// Most items in one answer, however short.
const MAX_ITEMS: usize = 100;

pub fn search(reading: &Reading, query: &str, cursor: Option<&str>) -> Answer<Value> {
    let found = search::search_within(reading.store, &reading.book, query, cursor, reading.reach)?;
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
    Ok(json!({
        "context": reading.context(),
        "bookContent": content(json!({ "hits": hits })),
        "next": found.next_cursor,
    }))
}

pub fn highlights(reading: &Reading, cursor: Option<u32>) -> Answer<Value> {
    let all = reading.store.library.highlights(&reading.book.id);
    let all = all.map_err(|error| error.code())?;
    let mut texts = HashMap::new();
    let mut seen = Vec::new();
    for highlight in all {
        if is_read(reading, &highlight, &mut texts)? {
            seen.push(highlight);
        }
    }
    let chapters = reading.chapters()?;
    let item =
        |highlight: &Highlight, room: usize| highlight_item(reading, &chapters, highlight, room);
    let size = |highlight: &Highlight| {
        chars(&highlight.passage.quote) + highlight.note.as_deref().map_or(0, chars)
    };
    paged(reading, "highlights", seen, cursor, size, item)
}

/// With the mode on, whether the whole highlight lies in what was read. Its end
/// is found in the raw text of its chapter; an end not found counts as after.
fn is_read(
    reading: &Reading,
    highlight: &Highlight,
    texts: &mut HashMap<u32, String>,
) -> Answer<bool> {
    let passage = &highlight.passage;
    if reading.reach.limit().is_none() {
        return Ok(true);
    }
    if !reading.reach.allows(passage.location) {
        return Ok(false);
    }
    let segment = passage.location.segment;
    if let Entry::Vacant(entry) = texts.entry(segment) {
        entry.insert(reading.raw_segment(segment)?);
    }
    let text = texts.get(&segment).map(String::as_str);
    let format = reading.format();
    let end = highlight_end(
        format,
        passage.location,
        &passage.anchor,
        &passage.quote,
        text,
    );
    Ok(end.is_some_and(|end| reading.reach.allows(end)))
}

fn highlight_item(
    reading: &Reading,
    chapters: &[Chapter],
    highlight: &Highlight,
    room: usize,
) -> Value {
    let passage = &highlight.passage;
    let note = highlight.note.as_deref();
    let total = chars(&passage.quote) + note.map_or(0, chars);
    let room = if total > room { room / 2 } else { room };
    json!({
        "color": highlight.color.tag(),
        "quote": cut(&passage.quote, room),
        "note": note.map(|note| cut(note, room)),
        "place": passage.location,
        "chapter": reading.chapter_view(chapters, passage.location.segment),
        "orphan": highlight.orphan,
    })
}

/// Notes of the whole book always pass: the user wrote them, they are not the book.
pub fn notes(reading: &Reading, cursor: Option<u32>) -> Answer<Value> {
    let all = reading.store.library.notes(&reading.book.id);
    let all = all.map_err(|error| error.code())?;
    let seen = all.into_iter().filter(|note| {
        let place = note.point.as_ref().map(|point| point.location);
        place.is_none_or(|at| reading.reach.allows(at))
    });
    let chapters = reading.chapters()?;
    let item = |note: &Note, room: usize| {
        let place = note.point.as_ref().map(|point| point.location);
        json!({
            "body": cut(&note.body, room),
            "source": note.source.tag(),
            "place": place,
            "chapter": place.map(|at| reading.chapter_view(&chapters, at.segment)),
        })
    };
    let size = |note: &Note| chars(&note.body);
    paged(reading, "notes", seen.collect(), cursor, size, item)
}

/// From the item `cursor` on, as many as fit in `MAX_RESPONSE_CHARS` of text.
/// One item that does not fit alone is cut to fit.
fn paged<T>(
    reading: &Reading,
    field: &str,
    items: Vec<T>,
    cursor: Option<u32>,
    size: impl Fn(&T) -> usize,
    item: impl Fn(&T, usize) -> Value,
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
    Ok(json!({
        "context": reading.context(),
        "bookContent": content(json!({ field: page })),
        "next": next,
    }))
}

fn chars(text: &str) -> usize {
    text.chars().count()
}

fn cut(text: &str, max: usize) -> &str {
    piece(text, 0, max).text
}
