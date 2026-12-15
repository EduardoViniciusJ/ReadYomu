//! The books the interface lists, opens and removes, and where each reading stopped.

use std::path::Path;

use readyomu_domain::{BookFormat, BookStatus, Location};
use serde::{Deserialize, Serialize};

use crate::import;
use crate::store::{Annotations, Book, Position, Store, StoreError};

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// A UUID with hyphens.
const BOOK_ID_LEN: usize = 36;
/// Real ones have less than a hundred characters.
const MAX_CFI_LEN: usize = 4_096;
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
        }
    }
}

/// Where the reader stopped. `segment` and `offset` are signed so that a negative
/// number gets a stable code too.
#[derive(Debug, Serialize, Deserialize)]
pub struct ReadingPosition {
    /// Empty for a PDF.
    cfi: String,
    progress: f64,
    /// Only a PDF uses these two, for now.
    #[serde(skip_serializing_if = "Option::is_none")]
    segment: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    offset: Option<i64>,
}

fn code(error: StoreError) -> &'static str {
    error.code()
}

/// The book, if it is in the library: not for a removed one. The id that comes
/// back is safe to use in a path.
pub fn find(store: &Store, id: &str) -> Result<Book> {
    if id.len() != BOOK_ID_LEN || uuid::Uuid::try_parse(id).is_err() {
        return Err("invalid_book_id");
    }
    let book = store.library.book(id).map_err(code)?;
    if book.removed {
        return Err(StoreError::NotFound.code());
    }
    Ok(book)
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
    let book = find(store, id)?;
    let saved = store.library.position(id).map_err(code)?;
    let is_pdf = book.format == BookFormat::Pdf;
    Ok(saved.map(|saved| {
        let Position {
            location,
            cfi,
            progress,
        } = saved.position;
        ReadingPosition {
            cfi: cfi.unwrap_or_default(),
            progress,
            segment: is_pdf.then_some(location.segment.into()),
            offset: is_pdf.then_some(location.offset.into()),
        }
    }))
}

pub fn save_position(store: &Store, id: &str, position: ReadingPosition) -> Result<()> {
    let book = find(store, id)?;
    let position = checked(position, book.format).ok_or(StoreError::InvalidValue.code())?;
    let saved = store.library.save_position(id, &position, None);
    saved.map_err(code)
}

/// `None` if a value is out of its limits. The store checks the progress.
fn checked(position: ReadingPosition, format: BookFormat) -> Option<Position> {
    let location = Location {
        segment: u32::try_from(position.segment.unwrap_or(0)).ok()?,
        offset: u32::try_from(position.offset.unwrap_or(0)).ok()?,
    };
    let past_page = format == BookFormat::Pdf && location.offset > MAX_PDF_OFFSET;
    if past_page || position.cfi.len() > MAX_CFI_LEN {
        return None;
    }
    Some(Position {
        location,
        cfi: Some(position.cfi).filter(|cfi| !cfi.is_empty()),
        progress: position.progress,
    })
}
