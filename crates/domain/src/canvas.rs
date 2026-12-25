//! The canvas of a book: cards, arrows and groups on an endless board.
//!
//! Sizes and places are in the board's own pixels, whatever the zoom. Text limits
//! count UTF-16 units, like the ones of the notes.

use crate::DomainError;

/// The longest highlight with the longest note fits: a card keeps both as text when
/// the highlight is deleted.
pub const MAX_CARD_UNITS: usize = 32_000;
/// UTF-16 units of the title of a group and of the text of an arrow.
pub const MAX_CANVAS_LABEL_UNITS: usize = 200;
/// Cards and groups of one book.
pub const MAX_CANVAS_NODES: usize = 2_000;
/// Arrows of one book.
pub const MAX_CANVAS_EDGES: usize = 4_000;

/// What a node of the board is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CanvasNodeKind {
    /// Shows a highlight of the book.
    Highlight,
    /// Shows a note of the book.
    Note,
    /// The user's own text, only on the board.
    Text,
    /// A frame with a title, around other cards.
    Group,
}

impl CanvasNodeKind {
    pub const fn tag(self) -> &'static str {
        match self {
            Self::Highlight => "highlight",
            Self::Note => "note",
            Self::Text => "text",
            Self::Group => "group",
        }
    }

    pub fn from_tag(_tag: &str) -> Option<Self> {
        None
    }

    /// The text a node of this kind may hold. A highlight and a note show the
    /// book's, so they hold none.
    pub fn check_body(self, _body: &str) -> Result<(), DomainError> {
        Ok(())
    }
}

/// Where a node is and how big. The place does not depend on its group.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CanvasRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl CanvasRect {
    pub fn check(self) -> Result<(), DomainError> {
        Ok(())
    }
}

/// The text of an arrow. It may be empty.
pub fn check_canvas_label(_label: &str) -> Result<(), DomainError> {
    Ok(())
}

/// Whether a board with this many nodes and arrows is still allowed.
pub fn check_canvas_size(_nodes: usize, _edges: usize) -> Result<(), DomainError> {
    Ok(())
}

#[cfg(test)]
mod tests;
