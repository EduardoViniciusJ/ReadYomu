//! `search_book`: finds a query in the text of one book, reading it directly.

use readyomu_domain::{BookSearch, DomainError, SearchCursor, SearchPage, SearchQuery};

use crate::store::{Book, Store, StoreError};

/// Book ids are UUIDs; anything much longer is not one.
const MAX_BOOK_ID_LEN: usize = 64;

/// The page of hits, or the stable code of why the search was refused.
pub fn search_book(
    store: &Store,
    book_id: &str,
    query: &str,
    cursor: Option<&str>,
) -> Result<SearchPage, &'static str> {
    if book_id.len() > MAX_BOOK_ID_LEN {
        return Err(StoreError::NotFound.code());
    }
    let book = store.library.book(book_id).map_err(|error| error.code())?;
    if book.removed {
        return Err(StoreError::NotFound.code());
    }
    search_within(store, &book, query, cursor)
}

/// Searches a book already found, for the AI tools.
pub fn search_within(
    store: &Store,
    book: &Book,
    query: &str,
    cursor: Option<&str>,
) -> Result<SearchPage, &'static str> {
    let query = SearchQuery::parse(query).map_err(DomainError::code)?;
    let cursor = cursor.map(SearchCursor::parse).transpose();
    let cursor = cursor.map_err(DomainError::code)?;
    let mut search = BookSearch::new(query, book.format, cursor);
    let first = cursor.map_or(0, SearchCursor::segment);
    let scanned = store
        .content
        .scan(&book.id, first, |n, text| search.feed(n, text));
    scanned.map_err(|error| error.code())?;
    search.finish().map_err(DomainError::code)
}
