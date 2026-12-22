//! No-spoiler mode (T35): what the AI may see of a book. With the mode on, nothing
//! after how far the user has read; the app applies it, the AI is only told.
//!
//! Text places count UTF-16 units, like the reader. A PDF page has no unit inside
//! it, only a height (0 to 1000): there the cut is an estimate, rounded so that it
//! stops early rather than late.

use crate::{BookFormat, HighlightAnchor, Location, TocItem};

/// The bottom of a PDF page (see `Location`).
pub const PDF_PAGE_END: u32 = 1_000;
/// A PDF without a table of contents is read in chapters of this many pages.
pub const PDF_PAGES_PER_CHAPTER: u32 = 10;

/// How far into a book the AI may see.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reach {
    limit: Option<Location>,
}

impl Reach {
    /// The mode is off.
    pub const fn everything() -> Self {
        Self { limit: None }
    }

    /// The mode is on and the user has read up to `reached`.
    pub const fn until(reached: Location) -> Self {
        Self {
            limit: Some(reached),
        }
    }

    pub const fn limit(self) -> Option<Location> {
        self.limit
    }

    pub fn allows(self, _at: Location) -> bool {
        true
    }

    /// The part of the text of `segment` the AI may see.
    pub fn visible(self, _format: BookFormat, _segment: u32, text: &str) -> &str {
        text
    }
}

/// UTF-16 units of `text`.
pub fn units(_text: &str) -> usize {
    0
}

/// The characters of `text` that lie whole between the units `from` and `to`.
pub fn slice_units(text: &str, _from: usize, _to: usize) -> &str {
    text
}

/// Where a highlight ends, for the no-spoiler check.
pub fn highlight_end(
    _format: BookFormat,
    start: Location,
    _anchor: &HighlightAnchor,
    _quote: &str,
) -> Location {
    start
}

/// Part of the book before `at`, from 0 to 1. `lengths` has the size of each
/// segment: characters, or anything for a PDF, whose pages count the same.
pub fn read_fraction(_format: BookFormat, _at: Location, _lengths: &[u64]) -> f64 {
    0.0
}

/// A chapter the AI can ask for: the segments `first..end`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chapter {
    /// `None` for text before the first entry, or a book without a table of contents.
    pub title: Option<String>,
    pub first: u32,
    pub end: u32,
}

/// The chapters of a book with `segments` segments.
pub fn chapters(_toc: &[TocItem], _segments: u32, _format: BookFormat) -> Vec<Chapter> {
    Vec::new()
}

/// The index of the chapter that holds `segment`.
pub fn chapter_of(_chapters: &[Chapter], _segment: u32) -> Option<usize> {
    None
}

/// The short line every answer starts with, in English for the AI. `progress`
/// and `read` go from 0 to 1.
pub fn context_line(_progress: f64, _read: f64, _on: bool) -> String {
    String::new()
}

#[cfg(test)]
mod tests;
