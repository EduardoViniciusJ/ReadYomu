//! The bookmarks of a book, as the interface sees them.

use serde::{Deserialize, Serialize};

use crate::library::{self, LocationInput, MAX_CFI_LEN};
use crate::store::{Bookmark, NewBookmark, Store, StoreError};

/// The longest quote and label, in characters.
const MAX_TEXT: usize = 200;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkSummary {
    id: String,
    /// Empty for a PDF.
    cfi: String,
    segment: u32,
    offset: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    x: Option<u32>,
    quote: String,
    label: Option<String>,
    created_at: i64,
}

impl From<Bookmark> for BookmarkSummary {
    fn from(bookmark: Bookmark) -> Self {
        Self {
            id: bookmark.id,
            cfi: bookmark.cfi.unwrap_or_default(),
            segment: bookmark.location.segment,
            offset: bookmark.location.offset,
            x: bookmark.x,
            quote: bookmark.quote,
            label: bookmark.label,
            created_at: bookmark.created_at,
        }
    }
}

/// The place to mark, not checked yet.
#[derive(Debug, Deserialize)]
pub struct BookmarkInput {
    cfi: String,
    #[serde(flatten)]
    location: LocationInput,
    x: Option<i64>,
    quote: String,
    label: Option<String>,
}

pub fn list(store: &Store, book_id: &str) -> Result<Vec<BookmarkSummary>, &'static str> {
    library::find(store, book_id)?;
    let bookmarks = store.library.bookmarks(book_id);
    let bookmarks = bookmarks.map_err(|error| error.code())?;
    Ok(bookmarks.into_iter().map(BookmarkSummary::from).collect())
}

pub fn add(
    store: &Store,
    book_id: &str,
    input: &BookmarkInput,
) -> Result<BookmarkSummary, &'static str> {
    let book = library::find(store, book_id)?;
    let too_long = |text: &str| text.chars().count() > MAX_TEXT;
    let invalid = StoreError::InvalidValue.code();
    let x = library::across(input.x, book.format).ok_or(invalid)?;
    let location = library::location(&input.location, book.format)
        .filter(|_| input.cfi.len() <= MAX_CFI_LEN)
        .filter(|_| !too_long(&input.quote) && !input.label.as_deref().is_some_and(too_long))
        .ok_or(invalid)?;
    let added = store.library.add_bookmark(&NewBookmark {
        book_id,
        location,
        x,
        cfi: Some(input.cfi.as_str()).filter(|cfi| !cfi.is_empty()),
        quote: &input.quote,
        label: input.label.as_deref(),
    });
    Ok(added.map_err(|error| error.code())?.into())
}

pub fn delete(store: &Store, book_id: &str, id: &str) -> Result<(), &'static str> {
    library::find(store, book_id)?;
    let deleted = store.library.delete_bookmark(book_id, id);
    deleted.map_err(|error| error.code())
}
