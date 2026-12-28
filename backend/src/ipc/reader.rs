//! What the reader tells the app for the AI tools (T35): the text the user
//! selected. It is kept in memory only, never saved.

use readyomu_domain::{BookFormat, same_text, slice_units};
use readyomu_protocol::MAX_RESPONSE_CHARS;
use serde::Deserialize;
use serde_json::Value;
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::annotations::{self, HighlightPlace};
use crate::current_book::{CurrentBook, Selection, Span};
use crate::library::{self, LocationInput};
use crate::mcp_bridge::passage::PassageRequests;
use crate::store::{Book, Database, Passage, Store, StoreError};

/// The app no longer waits for this place, or never asked for it.
const PASSAGE_NOT_WANTED: &str = "passage_not_wanted";

/// A selection as the window sends it. Checked before it is kept.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SelectionInput {
    pub start: LocationInput,
    pub end: LocationInput,
    /// Used only for a PDF, whose text on screen is not the one Rust extracted.
    pub text: String,
    /// The window cut `text` to the limit.
    #[serde(default)]
    pub truncated: bool,
    /// Where a highlight of it would be. Raw: a bad one only means that the selection
    /// cannot be highlighted.
    #[serde(default)]
    pub place: Option<Value>,
}

/// What the user selected in the open book now; `None` when nothing is. A
/// selection in another book is ignored. The old one goes first: a refused
/// selection leaves nothing behind.
#[tauri::command(async)]
pub fn set_reader_selection<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    current: State<'_, CurrentBook>,
    book_id: String,
    selection: Option<SelectionInput>,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    library::check_id(&book_id)?;
    current.select(&book_id, None);
    let selection = match selection {
        Some(input) => Some(checked(store(&database)?, &book_id, input)?),
        None => None,
    };
    current.select(&book_id, selection);
    Ok(())
}

/// Where a highlight of the passage the app asked for (`passage-wanted`) would be;
/// `None` when the reader did not find it. Raw, so that a bad place only refuses it.
#[tauri::command(async)]
pub fn place_passage<R: Runtime>(
    window: WebviewWindow<R>,
    requests: State<'_, PassageRequests>,
    request_id: String,
    place: Option<Value>,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let is_waiting = requests.answer(&request_id, place);
    is_waiting.then_some(()).ok_or(PASSAGE_NOT_WANTED.into())
}

/// The places fit the book and are in order; the text is not too long.
fn checked(store: &Store, id: &str, input: SelectionInput) -> Result<Selection, &'static str> {
    let invalid = StoreError::InvalidValue.code();
    let book = library::find(store, id)?;
    let start = library::location(&input.start, book.format).ok_or(invalid)?;
    let end = library::location(&input.end, book.format).ok_or(invalid)?;
    if end < start || input.text.chars().count() > MAX_RESPONSE_CHARS {
        return Err(invalid);
    }
    let span = Span { start, end };
    let passage = input.place.and_then(|place| highlightable(place, &book));
    let passage = passage.filter(|passage| passage.location == start);
    let passage = match passage {
        Some(passage) => is_selected(store, &book, span, &input.text, &passage)?.then_some(passage),
        None => None,
    };
    Ok(Selection {
        span,
        text: input.text,
        truncated: input.truncated,
        passage,
    })
}

/// The quote is the text the AI gets of the selection, so what it sees is what it
/// highlights. A selection in an EPUB or a TXT is inside one segment.
fn is_selected(
    store: &Store,
    book: &Book,
    span: Span,
    seen: &str,
    passage: &Passage,
) -> Result<bool, &'static str> {
    if book.format == BookFormat::Pdf {
        return Ok(same_text(seen, &passage.quote));
    }
    if span.start.segment != span.end.segment {
        return Ok(false);
    }
    let segment = store.content.segment(&book.id, span.start.segment);
    let text = segment.map_err(|error| error.code())?;
    let text = text.map(|segment| segment.text).unwrap_or_default();
    let (from, to) = (span.start.offset as usize, span.end.offset as usize);
    Ok(same_text(slice_units(&text, from, to), &passage.quote))
}

fn highlightable(place: Value, book: &Book) -> Option<Passage> {
    let place: HighlightPlace = serde_json::from_value(place).ok()?;
    annotations::passage(place, book).ok()
}
