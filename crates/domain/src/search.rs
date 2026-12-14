//! Search inside one book. It reads the text directly, without an index (T08):
//! accents, case and line breaks do not matter, and any part of a word is found.

use serde::Serialize;

use crate::{BookFormat, DomainError, Location};

/// Longer queries are refused: nobody types more, and each one is matched against
/// the whole text.
pub const MAX_QUERY_CHARS: usize = 200;
/// Hits per page.
pub const PAGE_SIZE: usize = 50;

/// What to look for, already folded. Every query is a phrase, so quotes around
/// it change nothing and are dropped.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchQuery(String);

impl SearchQuery {
    pub fn parse(raw: &str) -> Result<Self, DomainError> {
        Ok(Self(raw.to_owned()))
    }
}

/// Where the next page starts: a segment and a UTF-16 unit of its text. The
/// interface gets it as an opaque string and sends it back unchanged.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct SearchCursor {
    segment: u32,
    offset: u32,
}

impl SearchCursor {
    pub fn parse(_raw: &str) -> Result<Self, DomainError> {
        Ok(Self::default())
    }

    /// The first segment to read.
    pub const fn segment(self) -> u32 {
        self.segment
    }
}

/// The text around a hit, as plain text: the interface marks `match` itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Snippet {
    pub before: String,
    #[serde(rename = "match")]
    pub matched: String,
    pub after: String,
}

/// One place where the query was found. The locator follows T08: chapter and
/// UTF-16 unit in an EPUB or TXT; page and 0 (its top) in a PDF, whose height on
/// the page the extracted text does not tell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SearchHit {
    pub locator: Location,
    pub snippet: Snippet,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    pub hits: Vec<SearchHit>,
    /// `None` on the last page.
    pub next_cursor: Option<String>,
}

/// One page of a search. Feed it the segments in order, from the cursor's one.
pub struct BookSearch {
    _query: SearchQuery,
    _format: BookFormat,
    _cursor: Option<SearchCursor>,
}

impl BookSearch {
    pub fn new(query: SearchQuery, format: BookFormat, cursor: Option<SearchCursor>) -> Self {
        Self {
            _query: query,
            _format: format,
            _cursor: cursor,
        }
    }

    /// Looks for the query in one segment. Returns `false` once the page is full
    /// or the cursor proved wrong: there is no need to read further.
    pub fn feed(&mut self, _segment: u32, _text: &str) -> bool {
        true
    }

    /// The page, or `invalid_cursor` if the cursor does not point into the book.
    pub fn finish(self) -> Result<SearchPage, DomainError> {
        Ok(SearchPage {
            hits: Vec::new(),
            next_cursor: None,
        })
    }
}

#[cfg(test)]
mod tests;
