//! The canvas of the open book (T40): the AI reads it, adds cards that lead to a passage
//! links cards and puts its own in order. Nothing here changes what the user made or moved,
//! nor deletes anything.

use readyomu_domain::{Chapter, DomainError, check_ai_card, check_canvas_label};
use readyomu_protocol::Tool;
use serde_json::{Value, json};

use super::context::{Answer, Reading, content};
use super::lists::{cut, paged};
use super::passage::{self, Located, NOT_HIGHLIGHTABLE, Wanted, Window};
use super::scanned;
use super::writing::check_book;
use crate::current_book::CurrentBook;
use crate::store::{
    CanvasEdge, CanvasNode, Highlight, NewAiCard, Note, NotePoint, Passage, StoreError,
};

/// The book has no such card, or it is of another book.
const CARD_NOT_FOUND: &str = "card_not_found";
/// An arrow goes from a card to another one.
const CARD_TO_ITSELF: &str = "card_to_itself";

/// The book whose canvas a tool changes; `None` for one that does not.
pub fn changed_book(tool: &Tool) -> Option<&str> {
    match tool {
        Tool::CreateCanvasCard { book_id, .. }
        | Tool::LinkCanvasCards { book_id, .. }
        | Tool::ArrangeCanvas { book_id } => Some(book_id),
        _ => None,
    }
}

// --- Writing ---

/// The arguments of `create_canvas_card`, but for the book. The passage it leads to is in
/// `passage`, whose `text` is what the AI quoted.
pub struct NewCard {
    pub text: String,
    pub passage: Wanted,
    pub from: Option<String>,
    pub label: Option<String>,
}

/// What may be refused at once is checked before the window looks for the passage.
pub fn create_card(
    reading: &Reading,
    current: &CurrentBook,
    window: &Window,
    book_id: &str,
    card: &NewCard,
) -> Answer<Value> {
    check_book(reading, book_id)?;
    check_ai_card(&card.text).map_err(DomainError::code)?;
    let label = card.label.as_deref().unwrap_or_default();
    check_canvas_label(label).map_err(DomainError::code)?;
    let library = &reading.store.library;
    let from = card.from.as_deref();
    library.check_ai_card(book_id, from).map_err(code)?;
    let led = match lead(reading, current, window, &card.passage)? {
        Led::To(led) => led,
        Led::Repeated(places) => return Ok(places),
    };
    let new = NewAiCard {
        body: &card.text,
        place: led.place,
        from: from.map(|from| (from, label)),
    };
    let id = library.add_ai_card(book_id, new).map_err(code)?;
    let quote = led.passage.as_ref().map(|passage| &passage.quote);
    let mut answer = json!({
        "bookId": book_id,
        "id": id,
        "created": true,
        "placed": quote.is_some(),
        "reason": led.reason,
        "bookContent": content(json!({ "quote": quote })),
    });
    scanned::mark_quotes(reading, &mut answer, led.passage.as_deref())?;
    Ok(answer)
}

/// Where a card leads.
#[derive(Default)]
struct Lead {
    place: Option<NotePoint>,
    /// The passage there, as the book has it.
    passage: Option<Box<Passage>>,
    /// Why there is no place, when the AI quoted a passage.
    reason: Option<&'static str>,
}

enum Led {
    To(Lead),
    /// The text is in many places: what the AI is told, to choose one.
    Repeated(Value),
}

fn lead(reading: &Reading, current: &CurrentBook, window: &Window, wanted: &Wanted) -> Answer<Led> {
    if wanted.text.is_none() {
        return Ok(Led::To(Lead::default()));
    }
    let passage = match passage::locate(reading, current, window, wanted) {
        Ok(Located::At(passage)) => passage,
        Ok(Located::Repeated(places)) => return Ok(Led::Repeated(places)),
        // The reader cannot tell places in such a book, but the card is still useful.
        Err(NOT_HIGHLIGHTABLE) => {
            let reason = Some(NOT_HIGHLIGHTABLE);
            return Ok(Led::To(Lead {
                reason,
                ..Lead::default()
            }));
        }
        Err(code) => return Err(code),
    };
    let anchor = passage.anchor.start_point();
    let anchor = anchor.ok_or(DomainError::InvalidAnchor.code())?;
    let location = passage.location;
    Ok(Led::To(Lead {
        place: Some(NotePoint { location, anchor }),
        passage: Some(passage),
        reason: None,
    }))
}

/// Gives back the arrow already there, if any: `created` is false.
pub fn link_cards(
    reading: &Reading,
    book_id: &str,
    from: &str,
    to: &str,
    label: Option<&str>,
) -> Answer<Value> {
    check_book(reading, book_id)?;
    let label = label.unwrap_or_default();
    check_canvas_label(label).map_err(DomainError::code)?;
    if from == to {
        return Err(CARD_TO_ITSELF);
    }
    let library = &reading.store.library;
    let edge = library.add_ai_edge(book_id, from, to, label);
    let edge = edge.map_err(code)?;
    Ok(json!({ "bookId": book_id, "id": edge.id, "created": edge.created }))
}

/// Says how many cards moved.
pub fn arrange(reading: &Reading, book_id: &str) -> Answer<Value> {
    check_book(reading, book_id)?;
    let moved = reading.store.library.arrange_ai_cards(book_id);
    let moved = moved.map_err(code)?;
    Ok(json!({ "bookId": book_id, "moved": moved }))
}

fn code(error: StoreError) -> &'static str {
    match error {
        StoreError::NotFound => CARD_NOT_FOUND,
        other => other.code(),
    }
}

// --- Reading ---

/// A thing on the board, with what it shows of the book.
enum Item {
    Card(Box<CanvasNode>),
    Highlight(Box<CanvasNode>, Box<Highlight>),
    Note(Box<CanvasNode>, Box<Note>),
    Arrow(CanvasEdge),
}

impl Item {
    /// Its text and the note of its highlight.
    fn texts(&self) -> (&str, Option<&str>) {
        match self {
            Self::Card(node) => (&node.body, None),
            Self::Highlight(_, highlight) => (&highlight.passage.quote, highlight.note.as_deref()),
            Self::Note(_, note) => (&note.body, None),
            Self::Arrow(edge) => (&edge.label, None),
        }
    }

    fn size(&self) -> usize {
        let (text, note) = self.texts();
        text.chars().count() + note.map_or(0, |note| note.chars().count())
    }

    /// What it quotes of the book: the text of a card is of who wrote it.
    fn quoted(&self) -> Option<&Passage> {
        match self {
            Self::Highlight(_, highlight) => Some(&highlight.passage),
            Self::Card(_) | Self::Note(..) | Self::Arrow(_) => None,
        }
    }

    /// The segment of the book it leads to.
    fn segment(&self) -> Option<u32> {
        let place = match self {
            Self::Card(node) => node.place.as_ref(),
            Self::Highlight(_, highlight) => return Some(highlight.passage.location.segment),
            Self::Note(_, note) => note.point.as_ref(),
            Self::Arrow(_) => None,
        };
        place.map(|point| point.location.segment)
    }
}

/// The cards and groups, in the order they were made, and then the arrows.
pub fn read(reading: &Reading, cursor: Option<u32>) -> Answer<Value> {
    let chapters = reading.chapters()?;
    let items = items(reading).map_err(|error| error.code())?;
    let item = |item: &Item, room: usize| shown(reading, &chapters, item, room);
    paged(
        reading,
        "items",
        items,
        cursor,
        Item::size,
        item,
        Item::quoted,
    )
}

fn items(reading: &Reading) -> Result<Vec<Item>, StoreError> {
    let (library, book_id) = (&reading.store.library, &reading.book.id);
    let mut highlights = library.highlights(book_id)?;
    let mut notes = library.notes(book_id)?;
    // The lists are in the order of the book; here they are looked up by id.
    highlights.sort_by(|a, b| a.id.cmp(&b.id));
    notes.sort_by(|a, b| a.id.cmp(&b.id));
    let card = |node: CanvasNode| {
        let highlight = node.highlight_id.as_ref();
        let highlight = highlight.and_then(|id| highlights.binary_search_by(|h| h.id.cmp(id)).ok());
        let note = node.note_id.as_ref();
        let note = note.and_then(|id| notes.binary_search_by(|note| note.id.cmp(id)).ok());
        match (highlight, note) {
            (Some(at), _) => Item::Highlight(node.into(), highlights[at].clone().into()),
            (_, Some(at)) => Item::Note(node.into(), notes[at].clone().into()),
            _ => Item::Card(node.into()),
        }
    };
    let nodes = library.canvas_nodes(book_id)?.into_iter().map(card);
    let edges = library.canvas_edges(book_id)?.into_iter().map(Item::Arrow);
    Ok(nodes.chain(edges).collect())
}

fn shown(reading: &Reading, chapters: &[Chapter], item: &Item, room: usize) -> Value {
    let (text, note) = item.texts();
    // Half each when both do not fit.
    let room = if item.size() > room { room / 2 } else { room };
    let node = match item {
        Item::Arrow(edge) => {
            return json!({ "kind": "arrow", "id": edge.id, "from": edge.from_id,
                "to": edge.to_id, "text": cut(text, room) });
        }
        Item::Card(node) | Item::Highlight(node, _) | Item::Note(node, _) => node,
    };
    let chapter = item.segment().map(|at| reading.chapter_view(chapters, at));
    json!({
        "kind": node.kind.tag(),
        "id": node.id,
        "source": node.source.tag(),
        "text": cut(text, room),
        "note": note.map(|note| cut(note, room)),
        "group": node.group_id,
        "chapter": chapter,
    })
}
