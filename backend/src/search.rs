//! `search_book`: finds a query in the text of one book, reading it directly.

use readyomu_domain::SearchPage;

use crate::store::Store;

/// The page of hits, or the stable code of why the search was refused.
pub fn search_book(
    _store: &Store,
    _book_id: &str,
    _query: &str,
    _cursor: Option<&str>,
) -> Result<SearchPage, &'static str> {
    Err("not_implemented")
}
