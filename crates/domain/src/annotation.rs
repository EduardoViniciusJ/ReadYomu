//! Highlights and notes: where they are in a book and what they may hold.
//!
//! The interface makes the anchors, from the page it shows. Text positions and text
//! limits count UTF-16 units, like `length` in JavaScript: an emoji counts as two.

use serde::{Deserialize, Serialize};

use crate::{BookFormat, DomainError, Location};

/// UTF-16 units of the highlighted text.
pub const MAX_QUOTE_UNITS: usize = 20_000;
/// UTF-16 units of the text kept on each side of it.
pub const MAX_CONTEXT_UNITS: usize = 32;
/// UTF-16 units of a note.
pub const MAX_NOTE_UNITS: usize = 10_000;
/// Bytes. Real ones have less than a hundred.
const MAX_CFI_LEN: usize = 4_096;
const MAX_PARTS: usize = 20;
const MAX_RECTS_PER_PART: usize = 200;
/// For a PDF whose page count is not known: the most pages an import accepts.
const MAX_PAGES: u32 = 5_000;
/// The end of a PDF page (see `Location`).
const MAX_PDF_OFFSET: u32 = 1_000;
/// The browser rounds what it measures, so a rectangle may pass the page by a hair.
const ROUNDING: f64 = 0.001;

/// A key: the real color comes from the theme.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HighlightColor {
    Yellow,
    Green,
    Blue,
    Pink,
    Orange,
}

impl HighlightColor {
    pub const fn tag(self) -> &'static str {
        match self {
            Self::Yellow => "yellow",
            Self::Green => "green",
            Self::Blue => "blue",
            Self::Pink => "pink",
            Self::Orange => "orange",
        }
    }

    pub fn from_tag(tag: &str) -> Option<Self> {
        let all = [
            Self::Yellow,
            Self::Green,
            Self::Blue,
            Self::Pink,
            Self::Orange,
        ];
        all.into_iter().find(|color| color.tag() == tag)
    }
}

/// Who wrote a note.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoteSource {
    User,
    Ai,
}

impl NoteSource {
    pub const fn tag(self) -> &'static str {
        match self {
            Self::User => "user",
            Self::Ai => "ai",
        }
    }

    pub fn from_tag(tag: &str) -> Option<Self> {
        [Self::User, Self::Ai]
            .into_iter()
            .find(|source| source.tag() == tag)
    }
}

/// Where a highlight is, precise enough to draw it. One shape per book format.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum HighlightAnchor {
    Epub {
        cfi: String,
    },
    /// `start` and `end` are UTF-16 units of the whole text. They hold when the
    /// CFI does not, because it depends on how the app splits the text.
    Txt {
        cfi: String,
        start: u32,
        end: u32,
    },
    /// One part per page, in order.
    Pdf {
        parts: Vec<PagePart>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PagePart {
    /// Counted from 0, like the segment.
    pub page: u32,
    /// UTF-16 units of the page's text, as pdf.js gives it.
    pub start: u32,
    pub end: u32,
    pub rects: Vec<Rect>,
}

/// In fractions of the page, from its top left corner: zoom does not change it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// The point a note is attached to.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum NoteAnchor {
    /// EPUB and TXT.
    Text { cfi: String },
    /// `page` counts from 0; `y` is the height, as a fraction of the page.
    Pdf { page: u32, y: f64 },
}

// The rules come in the next commit; the tests describe them.
impl HighlightAnchor {
    pub fn check(&self, _: BookFormat, _: Location, _: Option<u32>) -> Result<(), DomainError> {
        Ok(())
    }
}

impl NoteAnchor {
    pub fn check(&self, _: BookFormat, _: Location, _: Option<u32>) -> Result<(), DomainError> {
        Ok(())
    }
}

pub fn check_quote(_: &str, _: &str, _: &str) -> Result<(), DomainError> {
    Ok(())
}

pub fn check_note(_: &str) -> Result<(), DomainError> {
    Ok(())
}

#[cfg(test)]
mod tests;
