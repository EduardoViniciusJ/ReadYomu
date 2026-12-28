//! Search inside one book. It reads the text directly, without an index (T08):
//! accents, case and line breaks do not matter, and any part of a word is found.

mod blocks;

use icu_normalizer::DecomposingNormalizerBorrowed;
use serde::Serialize;

use crate::{BookFormat, DomainError, Location};

pub use blocks::{BLOCK_CHARS, Block, OVERLAP_CHARS, blocks};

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
        if raw.chars().count() > MAX_QUERY_CHARS {
            return Err(DomainError::QueryTooLong);
        }
        let folded = fold(raw).text;
        let text = folded.trim_matches([' ', '"']);
        if text.is_empty() {
            return Err(DomainError::EmptyQuery);
        }
        Ok(Self(text.to_owned()))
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
    /// Only what `encode` writes: two decimal numbers joined by a dot.
    pub fn parse(raw: &str) -> Result<Self, DomainError> {
        let (segment, offset) = raw.split_once('.').ok_or(DomainError::InvalidCursor)?;
        Ok(Self {
            segment: number(segment)?,
            offset: number(offset)?,
        })
    }

    /// The first segment to read.
    pub const fn segment(self) -> u32 {
        self.segment
    }

    fn encode(self) -> String {
        format!("{}.{}", self.segment, self.offset)
    }
}

fn number(text: &str) -> Result<u32, DomainError> {
    if text.is_empty() || !text.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(DomainError::InvalidCursor);
    }
    text.parse().map_err(|_| DomainError::InvalidCursor)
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
    query: SearchQuery,
    format: BookFormat,
    start: SearchCursor,
    has_cursor: bool,
    started: bool,
    invalid_cursor: bool,
    /// Hits per page.
    limit: usize,
    /// One more than a page, to know whether there is a next one.
    hits: Vec<(SearchCursor, SearchHit)>,
}

impl BookSearch {
    pub fn new(query: SearchQuery, format: BookFormat, cursor: Option<SearchCursor>) -> Self {
        Self {
            query,
            format,
            start: cursor.unwrap_or_default(),
            has_cursor: cursor.is_some(),
            started: false,
            invalid_cursor: false,
            limit: PAGE_SIZE,
            hits: Vec::new(),
        }
    }

    /// Fewer hits than a whole page. The next cursor still goes on from the last one.
    pub fn limit(mut self, hits: usize) -> Self {
        self.limit = hits;
        self
    }

    /// Looks for the query in one segment. Returns `false` once the page is full
    /// or the cursor proved wrong: there is no need to read further.
    pub fn feed(&mut self, segment: u32, text: &str) -> bool {
        let from = if self.started {
            0
        } else {
            self.started = true;
            if self.has_cursor && !self.cursor_fits(segment, text) {
                self.invalid_cursor = true;
                return false;
            }
            self.start.offset
        };
        self.collect(segment, text, from);
        !self.is_full()
    }

    /// The page, or `invalid_cursor` if the cursor does not point into the book.
    pub fn finish(mut self) -> Result<SearchPage, DomainError> {
        if self.invalid_cursor || (self.has_cursor && !self.started) {
            return Err(DomainError::InvalidCursor);
        }
        let next = if self.is_full() {
            self.hits.pop()
        } else {
            None
        };
        Ok(SearchPage {
            hits: self.hits.into_iter().map(|(_, hit)| hit).collect(),
            next_cursor: next.map(|(cursor, _)| cursor.encode()),
        })
    }

    fn cursor_fits(&self, segment: u32, text: &str) -> bool {
        let units = text.encode_utf16().count();
        segment == self.start.segment && self.start.offset as usize <= units
    }

    fn is_full(&self) -> bool {
        self.hits.len() > self.limit
    }

    /// Adds the hits of `text` that start at UTF-16 unit `from` or later.
    fn collect(&mut self, segment: u32, text: &str, from: u32) {
        let folded = fold(text);
        let mut units = Utf16Counter::default();
        let needle = self.query.0.as_str();
        let mut at = 0;
        while !self.is_full() {
            let Some(found) = folded.text[at..].find(needle) else {
                return;
            };
            let begin = at + found;
            at = begin + needle.len();
            let (start, end) = folded.span(begin, at);
            let offset = units.advance(text, start);
            if offset < from {
                continue;
            }
            let hit = SearchHit {
                locator: self.locator(segment, offset),
                snippet: snippet(text, start, end),
            };
            self.hits.push((SearchCursor { segment, offset }, hit));
        }
    }

    fn locator(&self, segment: u32, offset: u32) -> Location {
        match self.format {
            BookFormat::Pdf => Location { segment, offset: 0 },
            BookFormat::Epub | BookFormat::Txt => Location { segment, offset },
        }
    }
}

/// Text folded for matching, and where each of its bytes came from.
struct Folded {
    text: String,
    /// Byte of the original text that produced each byte of `text`, plus the
    /// original length at the end.
    sources: Vec<u32>,
}

impl Folded {
    /// The original bytes of the folded range `begin..end`. The end takes in what
    /// folding dropped after the last character, such as a combining accent.
    fn span(&self, begin: usize, end: usize) -> (usize, usize) {
        let last = self.sources[end - 1];
        let stop = self.sources[end..].iter().find(|&&source| source > last);
        (
            self.sources[begin] as usize,
            *stop.unwrap_or(&last) as usize,
        )
    }

    fn push(&mut self, folded: char, source: usize) {
        self.text.push(folded);
        let source = source as u32;
        self.sources
            .extend(std::iter::repeat_n(source, folded.len_utf8()));
    }
}

/// Lowercase, without accents, typographic quotes made straight, and every run of
/// whitespace as one space.
fn fold(text: &str) -> Folded {
    let nfd = DecomposingNormalizerBorrowed::new_nfd();
    let mut folded = Folded {
        text: String::with_capacity(text.len()),
        sources: Vec::with_capacity(text.len() + 1),
    };
    let mut buffer = String::new();
    for (source, c) in text.char_indices() {
        if c.is_whitespace() {
            if !folded.text.ends_with(' ') {
                folded.push(' ', source);
            }
        } else if c.is_ascii() {
            folded.push(c.to_ascii_lowercase(), source);
        } else {
            buffer.clear();
            fold_char(&nfd, c, &mut buffer);
            buffer.chars().for_each(|f| folded.push(f, source));
        }
    }
    folded.sources.push(text.len() as u32);
    folded
}

pub(crate) fn fold_char(nfd: &DecomposingNormalizerBorrowed, c: char, out: &mut String) {
    match c {
        '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{201B}' | '\u{2BC}' => out.push('\''),
        '\u{201C}' | '\u{201D}' | '\u{201E}' | '\u{201F}' | '\u{AB}' | '\u{BB}' => out.push('"'),
        _ => {
            for lower in c.to_lowercase() {
                let mut bytes = [0; 4];
                let decomposed = nfd.normalize(lower.encode_utf8(&mut bytes));
                out.extend(decomposed.chars().filter(|c| !is_accent(*c)));
            }
        }
    }
}

/// Combining diacritical marks, the same `sort_key` drops.
fn is_accent(c: char) -> bool {
    ('\u{300}'..='\u{36F}').contains(&c)
}

/// UTF-16 units up to a byte, counted forward from the last call.
#[derive(Default)]
struct Utf16Counter {
    byte: usize,
    units: u32,
}

impl Utf16Counter {
    fn advance(&mut self, text: &str, byte: usize) -> u32 {
        self.units += text[self.byte..byte].encode_utf16().count() as u32;
        self.byte = byte;
        self.units
    }
}

/// Characters of context on each side of the hit.
const CONTEXT_CHARS: usize = 40;

fn snippet(text: &str, start: usize, end: usize) -> Snippet {
    let before = &text[..start];
    let from = before
        .char_indices()
        .rev()
        .nth(CONTEXT_CHARS - 1)
        .map_or(0, |(at, _)| at);
    let after = &text[end..];
    let to = after
        .char_indices()
        .nth(CONTEXT_CHARS)
        .map_or(after.len(), |(at, _)| at);
    Snippet {
        before: one_line(&before[from..]),
        matched: one_line(&text[start..end]),
        after: one_line(&after[..to]),
    }
}

/// Every run of whitespace as one space, so the snippet fits in one line.
fn one_line(text: &str) -> String {
    let mut line = String::with_capacity(text.len());
    for c in text.chars() {
        if !c.is_whitespace() {
            line.push(c);
        } else if !line.ends_with(' ') {
            line.push(' ');
        }
    }
    line
}

#[cfg(test)]
mod tests;
