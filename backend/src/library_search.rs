//! `search_library`: finds a query in the text of every book in the library.

use readyomu_domain::{BookSearch, DomainError, SearchHit, SearchQuery};
use serde::Serialize;

use crate::{
    library::BookSummary,
    store::{Book, Places, Store, StoreError},
};

/// Books per page.
pub const BOOKS_PER_PAGE: usize = 20;
/// Hits of each book; `search_book` goes on from its cursor.
pub const HITS_PER_BOOK: usize = 3;
/// Bytes of text one call may go over before it answers with what it has. The
/// interface shows that and asks for the next page.
const TEXT_PER_PAGE: usize = 16_000_000;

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

/// The books by title, from the one after `cursor`, which is the id of a book.
pub fn search(
    store: &Store,
    query: &str,
    cursor: Option<&str>,
) -> Result<LibraryPage, &'static str> {
    let query = SearchQuery::parse(query).map_err(DomainError::code)?;
    let books = store.library.books().map_err(|error| error.code())?;
    let first = first_after(&books, cursor).map_err(DomainError::code)?;
    find(store, &query, &books[first..]).map_err(|error| error.code())
}

fn first_after(books: &[Book], cursor: Option<&str>) -> Result<usize, DomainError> {
    let Some(cursor) = cursor else {
        return Ok(0);
    };
    let last = books.iter().position(|book| book.id == cursor);
    last.map(|at| at + 1).ok_or(DomainError::InvalidCursor)
}

fn find(store: &Store, query: &SearchQuery, books: &[Book]) -> Result<LibraryPage, StoreError> {
    let trigrams = query.trigrams();
    let lookup = trigrams.and_then(|trigrams| store.search.look(&trigrams));
    let mut page = LibraryPage {
        books: Vec::new(),
        next_cursor: None,
    };
    let mut read = 0;
    let mut last: Option<&Book> = None;
    for book in books {
        if page.books.len() == BOOKS_PER_PAGE || read >= TEXT_PER_PAGE {
            page.next_cursor = last.map(|book| book.id.clone());
            break;
        }
        last = Some(book);
        let Some(version) = store.texts.version(&book.id)? else {
            continue;
        };
        let places = lookup.as_ref().and_then(|l| l.places(&book.id, version));
        page.books
            .extend(find_in(store, query, book, places, &mut read)?);
    }
    Ok(page)
}

/// The first hits of a book, reading only `places` or, without them, everything.
fn find_in(
    store: &Store,
    query: &SearchQuery,
    book: &Book,
    places: Option<Places>,
    read: &mut usize,
) -> Result<Option<BookHits>, StoreError> {
    let search = BookSearch::new(query.clone(), book.format, None);
    let mut search = search.limit(HITS_PER_BOOK);
    let mut feed = |segment, text: &str| {
        *read += text.len();
        search.feed(segment, text)
    };
    match places {
        None => store.texts.scan(&book.id, feed)?,
        Some(places) => {
            for (segment, blocks) in places {
                let confirm = |text: &str| {
                    let has = |block| text.get(block).is_none_or(|piece| query.may_be_in(piece));
                    !blocks.into_iter().any(has) || feed(segment, text)
                };
                if store.texts.segment(&book.id, segment, confirm)? == Some(false) {
                    break;
                }
            }
        }
    }
    // Without a cursor, there is nothing to refuse.
    let found = search.finish().map_err(|_| StoreError::InvalidValue)?;
    Ok((!found.hits.is_empty()).then(|| BookHits {
        book: book.clone().into(),
        hits: found.hits,
        next_cursor: found.next_cursor,
    }))
}
