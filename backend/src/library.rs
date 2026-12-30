//! The books the interface lists, opens and removes, and where each reading stopped.

use std::path::Path;

use readyomu_domain::{Arrival, BookFormat, BookStatus, Location, Progress, Visible};
use serde::{Deserialize, Serialize};

use crate::import;
use crate::store::{Annotations, Book, Position, Store, StoreError};

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// A UUID with hyphens.
const BOOK_ID_LEN: usize = 36;
/// Real ones have less than a hundred characters.
pub const MAX_CFI_LEN: usize = 4_096;
/// The end of a PDF page (see `Location`).
const MAX_PDF_OFFSET: u32 = 1_000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSummary {
    id: String,
    title: String,
    author: Option<String>,
    language: Option<String>,
    format: &'static str,
    status: &'static str,
    progress: f64,
    last_opened_at: Option<i64>,
    imported_at: i64,
    page_count: Option<u32>,
    has_cover: bool,
}

impl From<Book> for BookSummary {
    fn from(book: Book) -> Self {
        Self {
            id: book.id,
            title: book.title,
            author: book.author,
            language: book.language,
            format: book.format.tag(),
            status: book.status.tag(),
            progress: book.progress,
            last_opened_at: book.last_opened_at,
            imported_at: book.created_at,
            page_count: book.page_count,
            has_cover: book.has_cover,
        }
    }
}

/// Where the reader stopped.
#[derive(Debug, Serialize)]
pub struct ReadingPosition {
    /// Empty for a PDF.
    cfi: String,
    progress: f64,
    #[serde(flatten)]
    location: Location,
    /// PDF only, from 0 to 1000: which half of a sheet it is in.
    #[serde(skip_serializing_if = "Option::is_none")]
    x: Option<u32>,
}

impl From<Position> for ReadingPosition {
    fn from(position: Position) -> Self {
        Self {
            cfi: position.cfi.unwrap_or_default(),
            progress: position.progress,
            location: position.location,
            x: position.x,
        }
    }
}

/// A `Location` not checked: signed, so that a negative number gets a stable code.
#[derive(Debug, Deserialize)]
pub struct LocationInput {
    pub segment: i64,
    pub offset: i64,
}

/// What the reader shows now and how it got there.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingStep {
    cfi: String,
    progress: f64,
    #[serde(flatten)]
    start: LocationInput,
    x: Option<i64>,
    visible_end: LocationInput,
    arrived_by: String,
}

fn code(error: StoreError) -> &'static str {
    error.code()
}

/// The book, if it is in the library: not for a removed one. The id that comes
/// back is safe to use in a path.
pub fn find(store: &Store, id: &str) -> Result<Book> {
    check_id(id)?;
    let book = store.library.book(id).map_err(code)?;
    if book.removed {
        return Err(StoreError::NotFound.code());
    }
    Ok(book)
}

/// A UUID with hyphens, so safe to use in a path.
pub fn check_id(id: &str) -> Result<()> {
    if id.len() != BOOK_ID_LEN || uuid::Uuid::try_parse(id).is_err() {
        return Err("invalid_book_id");
    }
    Ok(())
}

pub fn list(store: &Store) -> Result<Vec<BookSummary>> {
    let books = store.library.books().map_err(code)?;
    Ok(books.into_iter().map(BookSummary::from).collect())
}

/// Marks the book as opened now and, if it was unread, as being read.
pub fn open(store: &Store, id: &str) -> Result<BookSummary> {
    let book = find(store, id)?;
    store.library.mark_opened(id).map_err(code)?;
    if book.status == BookStatus::Unread {
        let reading = store.library.set_status(id, BookStatus::Reading);
        reading.map_err(code)?;
    }
    Ok(find(store, id)?.into())
}

/// Deletes the copy in the library folder, never the user's own file. The notes
/// stay in the database if `keep_notes`.
pub fn remove(store: &Store, library: &Path, id: &str, keep_notes: bool) -> Result<()> {
    let book = find(store, id)?;
    let annotations = if keep_notes {
        Annotations::Keep
    } else {
        Annotations::Delete
    };
    let files = import::set_aside(library, &book.id).map_err(|error| code(error.into()))?;
    let removed = store.remove_book(&book.id, annotations).map_err(code);
    if let Some(files) = files {
        if removed.is_err() {
            let _ = files.install(library, &book.id);
        } else {
            files.discard();
        }
    }
    removed
}

pub fn position(store: &Store, id: &str) -> Result<Option<ReadingPosition>> {
    find(store, id)?;
    let saved = store.library.position(id).map_err(code)?;
    Ok(saved.map(|saved| saved.position.into()))
}

/// Returns what the reader shows now, for the AI tools.
pub fn save_position(store: &Store, id: &str, step: ReadingStep) -> Result<Visible> {
    let book = find(store, id)?;
    let (position, now) = checked(step, book.format).ok_or(StoreError::InvalidValue.code())?;
    let before = store.library.position(id).map_err(code)?;
    let before = before.map(|saved| Progress {
        position: saved.position.location,
        reached: saved.reached,
    });
    let reached = readyomu_domain::reached(before, now, book.format);
    let saved = store
        .library
        .save_position(id, &position, reached, now.arrival);
    saved.map_err(code)?;
    let followed = store.library.follow_reading(id, now, book.format);
    followed.map_err(code)?;
    Ok(now)
}

/// The user says everything up to the saved position was read.
pub fn mark_read_until_here(store: &Store, id: &str) -> Result<()> {
    find(store, id)?;
    store.library.mark_read_until_here(id).map_err(code)
}

/// `None` if a value is out of its limits. The store checks the progress.
pub fn checked(step: ReadingStep, format: BookFormat) -> Option<(Position, Visible)> {
    let start = location(&step.start, format)?;
    let end = location(&step.visible_end, format)?;
    let arrival = Arrival::from_tag(&step.arrived_by)?;
    if end < start || step.cfi.len() > MAX_CFI_LEN {
        return None;
    }
    let position = Position {
        location: start,
        x: across(step.x, format)?,
        cfi: Some(step.cfi).filter(|cfi| !cfi.is_empty()),
        progress: step.progress,
    };
    let now = Visible {
        start,
        end,
        arrival,
    };
    Some((position, now))
}

/// How far across the page of a PDF, which only it has. `None` if it is not in the page.
pub fn across(x: Option<i64>, format: BookFormat) -> Option<Option<u32>> {
    let Some(x) = x else { return Some(None) };
    let x = u32::try_from(x).ok()?;
    (format == BookFormat::Pdf && x <= MAX_PDF_OFFSET).then_some(Some(x))
}

/// `None` if it is not a place of a book of this format.
pub fn location(input: &LocationInput, format: BookFormat) -> Option<Location> {
    let location = Location {
        segment: u32::try_from(input.segment).ok()?,
        offset: u32::try_from(input.offset).ok()?,
    };
    let past_page = format == BookFormat::Pdf && location.offset > MAX_PDF_OFFSET;
    (!past_page).then_some(location)
}
