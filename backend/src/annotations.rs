//! The highlights and notes of the books, as the interface sends and shows them.

use readyomu_domain::{
    DomainError, HighlightAnchor, HighlightColor, Location, NoteAnchor, check_note, check_quote,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::Value;

use crate::ai_edits::AiEditView;
use crate::library::find;
use crate::places::Places;
use crate::store::{AiEdit, Book, Highlight, Note, NotePoint, Passage, Store, StoreError};

/// Every failure is the stable code the interface translates.
pub type Result<T> = std::result::Result<T, &'static str>;

/// Bytes of a whole anchor, as JSON.
const MAX_ANCHOR_LEN: usize = 64 * 1024;

/// Where a highlight is. The numbers are signed, and the anchor is raw, so that a
/// bad value gets a stable code too.
#[derive(Debug, Deserialize)]
pub struct HighlightPlace {
    segment: i64,
    offset: i64,
    anchor: Value,
    quote: String,
    prefix: String,
    suffix: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct NotePlace {
    pub segment: i64,
    pub offset: i64,
    pub anchor: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HighlightView {
    id: String,
    segment: u32,
    offset: u32,
    anchor: HighlightAnchor,
    quote: String,
    prefix: String,
    suffix: String,
    color: &'static str,
    note: Option<String>,
    /// The text was not found in the book.
    orphan: bool,
    source: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    ai_edit: Option<AiEditView>,
    chapter: Option<String>,
    /// Estimated in an EPUB or a TXT.
    page: Option<u32>,
    /// The page the publisher printed, if the EPUB lists them: it replaces the estimate.
    #[serde(skip_serializing_if = "Option::is_none")]
    publisher_page: Option<String>,
    created_at: i64,
    updated_at: i64,
}

/// `segment`, `offset` and `anchor` are `None` in a note of the whole book.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteView {
    id: String,
    segment: Option<u32>,
    offset: Option<u32>,
    anchor: Option<NoteAnchor>,
    body: String,
    source: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    ai_edit: Option<AiEditView>,
    chapter: Option<String>,
    page: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    publisher_page: Option<String>,
    created_at: i64,
    updated_at: i64,
}

impl HighlightView {
    fn new(highlight: Highlight, places: &Places, edit: Option<AiEdit>) -> Self {
        let (color, note) = (highlight.color, highlight.note.as_deref());
        let ai_edit = edit.map(|edit| AiEditView::of_highlight(edit, color, note));
        let passage = highlight.passage;
        let place = places.at(passage.location);
        Self {
            id: highlight.id,
            segment: passage.location.segment,
            offset: passage.location.offset,
            anchor: passage.anchor,
            quote: passage.quote,
            prefix: passage.prefix,
            suffix: passage.suffix,
            color: highlight.color.tag(),
            note: highlight.note,
            orphan: highlight.orphan,
            source: highlight.source.tag(),
            ai_edit,
            chapter: place.chapter,
            page: place.page,
            publisher_page: place.publisher_page,
            created_at: highlight.created_at,
            updated_at: highlight.updated_at,
        }
    }
}

impl NoteView {
    fn new(note: Note, places: &Places, edit: Option<AiEdit>) -> Self {
        let ai_edit = edit.map(|edit| AiEditView::of_note(edit, &note.body));
        let location = note.point.as_ref().map(|point| point.location);
        let place = location.map(|at| places.at(at));
        let place = place.unwrap_or_default();
        Self {
            id: note.id,
            segment: location.map(|at| at.segment),
            offset: location.map(|at| at.offset),
            anchor: note.point.map(|point| point.anchor),
            body: note.body,
            source: note.source.tag(),
            ai_edit,
            chapter: place.chapter,
            page: place.page,
            publisher_page: place.publisher_page,
            created_at: note.created_at,
            updated_at: note.updated_at,
        }
    }
}

pub fn highlights(store: &Store, book_id: &str) -> Result<Vec<HighlightView>> {
    let book = find(store, book_id)?;
    let highlights = store.library.highlights(&book.id).map_err(code)?;
    let mut edits = store.library.last_highlight_edits(&book.id).map_err(code)?;
    let places = places(store, &book)?;
    let view = |highlight: Highlight| {
        let edit = edits.remove(&highlight.id);
        HighlightView::new(highlight, &places, edit)
    };
    Ok(highlights.into_iter().map(view).collect())
}

pub fn add_highlight(
    store: &Store,
    book_id: &str,
    place: HighlightPlace,
    color: &str,
    note: Option<&str>,
) -> Result<HighlightView> {
    let book = find(store, book_id)?;
    let passage = passage(place, &book)?;
    let (color, note) = (parse_color(color)?, optional_note(note)?);
    let id = store.library.add_highlight(&book.id, &passage, color, note);
    highlight_view(store, &book, &id.map_err(code)?)
}

pub fn set_color(store: &Store, id: &str, color: &str) -> Result<()> {
    highlighted_book(store, id)?;
    let color = parse_color(color)?;
    store.library.set_highlight_color(id, color).map_err(code)
}

pub fn set_note(store: &Store, id: &str, note: Option<&str>) -> Result<()> {
    highlighted_book(store, id)?;
    let note = optional_note(note)?;
    store.library.set_highlight_note(id, note).map_err(code)
}

pub fn move_highlight(store: &Store, id: &str, place: HighlightPlace) -> Result<HighlightView> {
    let book = highlighted_book(store, id)?;
    let passage = passage(place, &book)?;
    store.library.move_highlight(id, &passage).map_err(code)?;
    highlight_view(store, &book, id)
}

pub fn mark_orphan(store: &Store, id: &str) -> Result<()> {
    highlighted_book(store, id)?;
    store.library.mark_highlight_orphan(id).map_err(code)
}

pub fn delete_highlight(store: &Store, id: &str) -> Result<()> {
    highlighted_book(store, id)?;
    store.library.delete_highlight(id).map_err(code)
}

pub fn notes(store: &Store, book_id: &str) -> Result<Vec<NoteView>> {
    let book = find(store, book_id)?;
    let notes = store.library.notes(&book.id).map_err(code)?;
    let mut edits = store.library.last_note_edits(&book.id).map_err(code)?;
    let places = places(store, &book)?;
    let view = |note: Note| {
        let edit = edits.remove(&note.id);
        NoteView::new(note, &places, edit)
    };
    Ok(notes.into_iter().map(view).collect())
}

pub fn add_note(
    store: &Store,
    book_id: &str,
    place: Option<NotePlace>,
    body: &str,
) -> Result<NoteView> {
    let book = find(store, book_id)?;
    let point = place.map(|place| point(place, &book)).transpose()?;
    check_note(body).map_err(DomainError::code)?;
    let id = store.library.add_note(&book.id, point.as_ref(), body);
    note_view(store, &book, &id.map_err(code)?)
}

pub fn edit_note(store: &Store, id: &str, body: &str) -> Result<()> {
    noted_book(store, id)?;
    check_note(body).map_err(DomainError::code)?;
    store.library.edit_note(id, body).map_err(code)
}

pub fn delete_note(store: &Store, id: &str) -> Result<()> {
    noted_book(store, id)?;
    store.library.delete_note(id).map_err(code)
}

fn code(error: StoreError) -> &'static str {
    error.code()
}

fn places(store: &Store, book: &Book) -> Result<Places> {
    Places::of(store, book).map_err(code)
}

/// One highlight of a book, as the lists show it.
pub fn highlight_view(store: &Store, book: &Book, id: &str) -> Result<HighlightView> {
    let highlight = store.library.highlight(id).map_err(code)?;
    let edits = store.library.last_highlight_edits(&book.id);
    let edit = edits.map_err(code)?.remove(id);
    Ok(HighlightView::new(highlight, &places(store, book)?, edit))
}

/// The same for a note.
pub fn note_view(store: &Store, book: &Book, id: &str) -> Result<NoteView> {
    let note = store.library.note(id).map_err(code)?;
    let edits = store.library.last_note_edits(&book.id);
    let edit = edits.map_err(code)?.remove(id);
    Ok(NoteView::new(note, &places(store, book)?, edit))
}

/// The book of a highlight. What a removed book kept is out of reach.
pub fn highlighted_book(store: &Store, id: &str) -> Result<Book> {
    let highlight = store.library.highlight(id).map_err(code)?;
    find(store, &highlight.book_id)
}

/// The same for a note.
pub fn noted_book(store: &Store, id: &str) -> Result<Book> {
    let note = store.library.note(id).map_err(code)?;
    find(store, &note.book_id)
}

/// The place of a highlight, checked.
pub fn passage(place: HighlightPlace, book: &Book) -> Result<Passage> {
    let location = location(place.segment, place.offset)?;
    let anchor: HighlightAnchor = read_anchor(place.anchor)?;
    let fits = anchor.check(book.format, location, book.page_count);
    fits.map_err(DomainError::code)?;
    check_quote(&place.quote, &place.prefix, &place.suffix).map_err(DomainError::code)?;
    Ok(Passage {
        location,
        anchor,
        quote: place.quote,
        prefix: place.prefix,
        suffix: place.suffix,
    })
}

/// The place of a note or of a page on the canvas, checked.
pub fn point(place: NotePlace, book: &Book) -> Result<NotePoint> {
    let location = location(place.segment, place.offset)?;
    let anchor: NoteAnchor = read_anchor(place.anchor)?;
    let fits = anchor.check(book.format, location, book.page_count);
    fits.map_err(DomainError::code)?;
    Ok(NotePoint { location, anchor })
}

fn location(segment: i64, offset: i64) -> Result<Location> {
    let number = |value| u32::try_from(value).map_err(|_| DomainError::InvalidValue.code());
    Ok(Location {
        segment: number(segment)?,
        offset: number(offset)?,
    })
}

fn read_anchor<T: DeserializeOwned>(anchor: Value) -> Result<T> {
    let invalid = DomainError::InvalidAnchor.code();
    if anchor.to_string().len() > MAX_ANCHOR_LEN {
        return Err(invalid);
    }
    serde_json::from_value(anchor).map_err(|_| invalid)
}

pub fn parse_color(color: &str) -> Result<HighlightColor> {
    HighlightColor::from_tag(color).ok_or(DomainError::InvalidColor.code())
}

/// A highlight may have no note: an empty one counts as none.
fn optional_note(note: Option<&str>) -> Result<Option<&str>> {
    match note.map(|text| (text, check_note(text))) {
        None | Some((_, Err(DomainError::EmptyNote))) => Ok(None),
        Some((text, Ok(()))) => Ok(Some(text)),
        Some((_, Err(error))) => Err(error.code()),
    }
}
