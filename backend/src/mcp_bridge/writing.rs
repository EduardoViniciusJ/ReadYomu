//! The notes and highlights the AI creates and edits, always in the open book. There
//! is nothing here to delete: what the user wrote is theirs.

use readyomu_domain::{DomainError, NoteAnchor, check_note};
use readyomu_protocol::Tool;
use serde_json::{Value, json};

use super::context::{Answer, Reading, content};
use super::reading::NO_SELECTION;
use super::scanned;
use crate::annotations::parse_color;
use crate::store::{AiHighlight, NotePoint, StoreError};

/// The book the AI means is not the open one: the user may have opened another since.
pub const ANOTHER_BOOK_OPEN: &str = "another_book_open";
/// The reader has not said where it is, so a note has no page to be on.
const PLACE_UNKNOWN: &str = "place_unknown";
/// The selected text has no place a highlight can keep.
const NOT_HIGHLIGHTABLE: &str = "selection_not_highlightable";
/// Neither a color nor a note was given.
const NOTHING_TO_CHANGE: &str = "nothing_to_change";
/// The end of a PDF page, in the units of a place.
const PAGE_UNITS: f64 = 1_000.0;

/// Whether the answer of a writing tool is of one that changed nothing.
pub fn changed_nothing(answer: &Value) -> bool {
    answer["created"] == false || answer["moved"] == 0
}

/// The book a tool changes; `None` for one that only reads.
pub fn changed_book(tool: &Tool) -> Option<&str> {
    match tool {
        Tool::CreateNote { book_id, .. }
        | Tool::EditNote { book_id, .. }
        | Tool::CreateHighlight { book_id, .. }
        | Tool::HighlightPassage { book_id, .. }
        | Tool::EditHighlight { book_id, .. } => Some(book_id),
        _ => None,
    }
}

/// On the page the reader is at, so that the user finds it there.
pub fn create_note(reading: &Reading, book_id: &str, body: &str) -> Answer<Value> {
    check_book(reading, book_id)?;
    check_text(body)?;
    let point = here(reading)?;
    let id = reading.store.library.add_ai_note(book_id, &point, body);
    let id = id.map_err(|error| error.code())?;
    Ok(json!({ "bookId": book_id, "id": id }))
}

/// Gives the old text back. The user can undo the edit; the AI cannot.
pub fn edit_note(reading: &Reading, book_id: &str, id: &str, body: &str) -> Answer<Value> {
    check_book(reading, book_id)?;
    let library = &reading.store.library;
    let note = library.note(id).map_err(|error| error.code())?;
    check_owner(&note.book_id, book_id)?;
    check_text(body)?;
    let before = library.ai_edit_note(id, body);
    let before = before.map_err(|error| error.code())?;
    Ok(json!({
        "bookId": book_id,
        "id": id,
        "bookContent": content(json!({ "previousBody": before.body })),
    }))
}

/// Highlights the selected text, where the window said it is. If it already is, the
/// answer has the highlight there, as it was: `created` is false.
pub fn create_highlight(
    reading: &Reading,
    book_id: &str,
    color: &str,
    note: Option<&str>,
) -> Answer<Value> {
    check_book(reading, book_id)?;
    let color = parse_color(color)?;
    note.map(check_text).transpose()?;
    let selection = reading.open.selection.as_ref().ok_or(NO_SELECTION)?;
    let passage = selection.passage.as_ref().ok_or(NOT_HIGHLIGHTABLE)?;
    let library = &reading.store.library;
    let added = library.add_ai_highlight(book_id, passage, color, note);
    let (id, created, color, note) = match added.map_err(|error| error.code())? {
        AiHighlight::Created(id) => (id, true, color, note.map(str::to_owned)),
        AiHighlight::Existing(there) => (there.id, false, there.color, there.note),
    };
    let mut answer = json!({
        "bookId": book_id,
        "id": id,
        "created": created,
        "color": color.tag(),
        "bookContent": content(json!({ "quote": passage.quote, "note": note })),
    });
    scanned::mark_quotes(reading, &mut answer, [passage])?;
    Ok(answer)
}

/// Changes the color, the note or both, all or nothing. An empty note is refused: it
/// would delete the one there.
pub fn edit_highlight(
    reading: &Reading,
    book_id: &str,
    id: &str,
    color: Option<&str>,
    note: Option<&str>,
) -> Answer<Value> {
    check_book(reading, book_id)?;
    let library = &reading.store.library;
    let highlight = library.highlight(id).map_err(|error| error.code())?;
    check_owner(&highlight.book_id, book_id)?;
    if color.is_none() && note.is_none() {
        return Err(NOTHING_TO_CHANGE);
    }
    let color = color.map(parse_color).transpose()?;
    note.map(check_text).transpose()?;
    let before = library.ai_edit_highlight(id, color, note);
    let before = before.map_err(|error| error.code())?;
    Ok(json!({
        "bookId": book_id,
        "id": id,
        "previousColor": before.color.tag(),
        "bookContent": content(json!({ "previousNote": before.note })),
    }))
}

pub fn check_book(reading: &Reading, book_id: &str) -> Answer<()> {
    let is_open = reading.book.id == book_id;
    is_open.then_some(()).ok_or(ANOTHER_BOOK_OPEN)
}

/// What belongs to another book is as good as missing.
fn check_owner(owner: &str, book_id: &str) -> Answer<()> {
    let is_owner = owner == book_id;
    is_owner.then_some(()).ok_or(StoreError::NotFound.code())
}

pub fn check_text(text: &str) -> Answer<()> {
    check_note(text).map_err(DomainError::code)
}

/// The place saved when the reader last stopped. In an EPUB or a TXT it needs the
/// exact point (`cfi`), which only the window can tell.
fn here(reading: &Reading) -> Answer<NotePoint> {
    let saved = reading.saved.as_ref().ok_or(PLACE_UNKNOWN)?;
    let location = saved.location;
    let anchor = match (reading.is_pdf(), &saved.cfi) {
        (true, _) => NoteAnchor::Pdf {
            page: location.segment,
            y: f64::from(location.offset) / PAGE_UNITS,
            x: saved.x.map(|x| f64::from(x) / PAGE_UNITS),
        },
        (false, Some(cfi)) => NoteAnchor::Text { cfi: cfi.clone() },
        (false, None) => return Err(PLACE_UNKNOWN),
    };
    let fits = anchor.check(reading.format(), location, reading.book.page_count);
    fits.map_err(|_| PLACE_UNKNOWN)?;
    Ok(NotePoint { location, anchor })
}
