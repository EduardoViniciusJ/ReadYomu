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
/// Pages of a PDF one highlight may cover.
pub const MAX_HIGHLIGHT_PAGES: usize = 20;
const MAX_RECTS_PER_PART: usize = 200;
/// For a PDF whose page count is not known: the most pages an import accepts.
const MAX_PAGES: u32 = 5_000;
/// The end of a PDF page (see `Location`).
const MAX_PDF_OFFSET: u32 = 1_000;
/// The browser rounds what it measures, so a rectangle may pass the page by a hair.
const ROUNDING: f64 = 0.001;

/// A key: the real color comes from the theme.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HighlightColor {
    #[default]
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
    /// `page` counts from 0; `y` is the height, as a fraction of the page. `x` is how
    /// far across, when the page was split or turned: it tells the halves apart.
    Pdf {
        page: u32,
        y: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        x: Option<f64>,
    },
}

impl HighlightAnchor {
    /// Whether it fits a book of this format and agrees with the location.
    pub fn check(
        &self,
        format: BookFormat,
        at: Location,
        page_count: Option<u32>,
    ) -> Result<(), DomainError> {
        check_location(format, at)?;
        let fits = match (format, self) {
            (BookFormat::Epub, Self::Epub { cfi }) => is_cfi(cfi),
            (BookFormat::Txt, Self::Txt { cfi, start, end }) => is_cfi(cfi) && start < end,
            (BookFormat::Pdf, Self::Pdf { parts }) => parts_fit(parts, at, page_count),
            _ => false,
        };
        fits.then_some(()).ok_or(DomainError::InvalidAnchor)
    }

    /// The point where it starts, for what only leads there.
    /// `None` in a PDF without a rectangle, which `check` refuses.
    pub fn start_point(&self) -> Option<NoteAnchor> {
        match self {
            Self::Epub { cfi } | Self::Txt { cfi, .. } => {
                Some(NoteAnchor::Text { cfi: cfi.clone() })
            }
            Self::Pdf { parts } => {
                let part = parts.first()?;
                let line = part.rects.first()?;
                Some(NoteAnchor::Pdf {
                    page: part.page,
                    y: line.y,
                    x: Some(line.x + line.w / 2.0),
                })
            }
        }
    }
}

impl NoteAnchor {
    /// Whether it fits a book of this format and agrees with the location.
    pub fn check(
        &self,
        format: BookFormat,
        at: Location,
        page_count: Option<u32>,
    ) -> Result<(), DomainError> {
        check_location(format, at)?;
        let fits = match (format, self) {
            (BookFormat::Epub | BookFormat::Txt, Self::Text { cfi }) => is_cfi(cfi),
            (BookFormat::Pdf, Self::Pdf { page, y, x }) => {
                *page == at.segment
                    && page_exists(*page, page_count)
                    && is_fraction(*y)
                    && x.is_none_or(is_fraction)
            }
            _ => false,
        };
        fits.then_some(()).ok_or(DomainError::InvalidAnchor)
    }
}

/// A highlight has some visible text, and only a little context around it.
pub fn check_quote(quote: &str, prefix: &str, suffix: &str) -> Result<(), DomainError> {
    let fits = !is_blank(quote)
        && units(quote) <= MAX_QUOTE_UNITS
        && units(prefix) <= MAX_CONTEXT_UNITS
        && units(suffix) <= MAX_CONTEXT_UNITS;
    fits.then_some(()).ok_or(DomainError::InvalidQuote)
}

/// White space, as the browser sees it: U+FEFF is one too.
pub fn is_space(c: char) -> bool {
    c.is_whitespace() || c == '\u{feff}'
}

/// Whether two texts have the same letters. Pages differ in white space, so it does
/// not count.
pub fn same_text(a: &str, b: &str) -> bool {
    let letters = |text: &str| -> String { text.chars().filter(|c| !is_space(*c)).collect() };
    letters(a) == letters(b)
}

/// A note with only spaces counts as empty.
pub fn check_note(text: &str) -> Result<(), DomainError> {
    if is_blank(text) {
        Err(DomainError::EmptyNote)
    } else if units(text) > MAX_NOTE_UNITS {
        Err(DomainError::NoteTooLong)
    } else {
        Ok(())
    }
}

fn is_blank(text: &str) -> bool {
    text.trim().is_empty()
}

pub(crate) fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

fn check_location(format: BookFormat, at: Location) -> Result<(), DomainError> {
    let fits = match format {
        BookFormat::Epub => true,
        BookFormat::Txt => at.segment == 0,
        BookFormat::Pdf => at.offset <= MAX_PDF_OFFSET,
    };
    fits.then_some(()).ok_or(DomainError::InvalidValue)
}

fn is_cfi(text: &str) -> bool {
    text.len() <= MAX_CFI_LEN && text.starts_with("epubcfi(") && text.ends_with(')')
}

fn parts_fit(parts: &[PagePart], at: Location, page_count: Option<u32>) -> bool {
    parts.len() <= MAX_HIGHLIGHT_PAGES
        && parts.first().is_some_and(|part| part.page == at.segment)
        && parts.is_sorted_by(|a, b| a.page < b.page)
        && parts.iter().all(|part| part_fits(part, page_count))
}

fn part_fits(part: &PagePart, page_count: Option<u32>) -> bool {
    page_exists(part.page, page_count)
        && part.start < part.end
        && (1..=MAX_RECTS_PER_PART).contains(&part.rects.len())
        && part.rects.iter().all(rect_fits)
}

pub(crate) fn page_exists(page: u32, page_count: Option<u32>) -> bool {
    page < page_count.unwrap_or(MAX_PAGES)
}

pub(crate) fn rect_fits(rect: &Rect) -> bool {
    rect.w > 0.0
        && rect.h > 0.0
        && [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h]
            .into_iter()
            .all(is_fraction)
}

fn is_fraction(value: f64) -> bool {
    (-ROUNDING..=1.0 + ROUNDING).contains(&value)
}

#[cfg(test)]
mod tests;
