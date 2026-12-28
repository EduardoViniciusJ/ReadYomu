//! How the pages of one PDF are shown: margins cut, sheets split and pages turned.
//! Everything saved about a book stays in the original page; this only changes the view.

use serde::{Deserialize, Serialize};

use crate::annotation::{page_exists, rect_fits};
use crate::{BookFormat, DomainError, Rect};

/// A smaller area than this, across or down, is a mistake and not a page.
const MIN_SIDE: f64 = 0.1;

/// Everything off is how a book opens for the first time.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PdfView {
    pub crop_margins: bool,
    /// A sheet wider than tall shows as two pages.
    pub split_pages: bool,
    /// Degrees clockwise, of every page without a turn of its own.
    pub turn: u16,
    /// In the order of the pages, each at most once.
    pub page_turns: Vec<PageTurn>,
    /// What the margins leave; `None` until the reader measures them.
    pub content: Option<ContentAreas>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PageTurn {
    /// Counted from 0.
    pub page: u32,
    pub turn: u16,
}

/// In fractions of the original page. Facing pages have mirrored margins.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ContentAreas {
    pub odd: Rect,
    pub even: Rect,
}

impl PdfView {
    /// Whether a book of this format and number of pages can be shown like this.
    pub fn check(&self, format: BookFormat, page_count: Option<u32>) -> Result<(), DomainError> {
        let turns = &self.page_turns;
        let fits = format == BookFormat::Pdf
            && is_turn(self.turn)
            && turns.is_sorted_by(|a, b| a.page < b.page)
            && turns
                .iter()
                .all(|own| is_turn(own.turn) && page_exists(own.page, page_count))
            && self
                .content
                .is_none_or(|content| area_fits(&content.odd) && area_fits(&content.even));
        fits.then_some(()).ok_or(DomainError::InvalidPdfView)
    }
}

fn is_turn(degrees: u16) -> bool {
    matches!(degrees, 0 | 90 | 180 | 270)
}

fn area_fits(area: &Rect) -> bool {
    rect_fits(area) && area.w >= MIN_SIDE && area.h >= MIN_SIDE
}

#[cfg(test)]
mod tests;
