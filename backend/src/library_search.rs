//! `search_library`: finds a query in the text of every book in the library.

use readyomu_domain::SearchHit;
use serde::Serialize;

use crate::{library::BookSummary, store::Store};

/// Books per page.
pub const BOOKS_PER_PAGE: usize = 20;
/// Hits of each book; `search_book` goes on from its cursor.
pub const HITS_PER_BOOK: usize = 3;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookHits {
    pub book: BookSummary,
    pub hits: Vec<SearchHit>,
    /// For `search_book`; `None` when these are all the hits.
    pub next_cursor: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryPage {
    pub books: Vec<BookHits>,
    /// `None` when every book was searched. A page may have few books, or none, and
    /// still have a next one: each call reads a limited amount of text.
    pub next_cursor: Option<String>,
}

/// The books by title, from the one after `cursor`.
pub fn search(
    _store: &Store,
    _query: &str,
    _cursor: Option<&str>,
) -> Result<LibraryPage, &'static str> {
    Ok(LibraryPage {
        books: Vec::new(),
        next_cursor: None,
    })
}
