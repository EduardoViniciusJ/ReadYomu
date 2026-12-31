//! The canvas of a book: cards, arrows and groups on an endless board.
//!
//! Sizes and places are in the board's own pixels, whatever the zoom. Text limits
//! count UTF-16 units, like the ones of the notes.

use std::fmt;

use crate::annotation::units;
use crate::{Color, DomainError, HighlightColor};

mod arrange;
mod image;
mod spot;
mod stroke;

pub use arrange::arrange;
pub use image::{
    CanvasImage, MAX_CANVAS_IMAGE_BYTES, MAX_CANVAS_IMAGE_PIXELS, MAX_CANVAS_IMAGES,
    check_canvas_images,
};
pub use spot::{MAX_AI_CARD_UNITS, card_size, check_ai_card, free_spot};
pub use stroke::{
    MAX_CHANGED_POINTS, MAX_STROKE_POINTS, StrokeShape, StrokeTool, check_changed_points,
    check_drawn_at,
};

/// The longest highlight with the longest note fits: a card keeps both as text when
/// the highlight is deleted.
pub const MAX_CARD_UNITS: usize = 32_000;
/// UTF-16 units of the title of a group and of the text of an arrow.
pub const MAX_CANVAS_LABEL_UNITS: usize = 200;
/// Cards, arrows, strokes or ids in one list of a save. The board itself has no limit; no
/// gesture of the user makes a change this big.
pub const MAX_CANVAS_CHANGES: usize = 100_000;
/// Cards the AI made on one board: it stops there, in case it goes on by mistake.
pub const MAX_AI_CARDS: usize = 2_000;
/// Arrows the AI draws between cards while the app is open.
pub const MAX_AI_ARROWS: usize = 4_000;
/// How far from the center of the board a node may be: room for millions of cards. Much
/// farther, a browser no longer draws in the right place.
const MAX_PLACE: f64 = 1_000_000.0;
const MIN_SIDE: f64 = 40.0;
const MAX_SIDE: f64 = 10_000.0;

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
    /// A page of the book: the photo of a PDF's, or the text that was on the screen.
    Page,
    /// A picture of the user.
    Image,
    /// A drawn shape, with a text inside.
    Shape,
}

impl CanvasNodeKind {
    pub const fn tag(self) -> &'static str {
        match self {
            Self::Highlight => "highlight",
            Self::Note => "note",
            Self::Text => "text",
            Self::Group => "group",
            Self::Page => "page",
            Self::Image => "image",
            Self::Shape => "shape",
        }
    }

    pub fn from_tag(tag: &str) -> Option<Self> {
        let kinds = [
            Self::Highlight,
            Self::Note,
            Self::Text,
            Self::Group,
            Self::Page,
            Self::Image,
            Self::Shape,
        ];
        kinds.into_iter().find(|kind| kind.tag() == tag)
    }

    /// The text a node of this kind may hold. A highlight and a note show the
    /// book's, and a picture has only itself, so they hold none.
    pub fn check_body(self, body: &str) -> Result<(), DomainError> {
        match self {
            Self::Highlight | Self::Note | Self::Image => {
                let empty = body.is_empty();
                empty.then_some(()).ok_or(DomainError::InvalidValue)
            }
            Self::Text | Self::Page | Self::Shape => fits(body, MAX_CARD_UNITS),
            Self::Group => check_canvas_label(body),
        }
    }
}

/// What a shape card looks like.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CanvasShape {
    Rectangle,
    Ellipse,
    Diamond,
}

impl CanvasShape {
    pub const fn tag(self) -> &'static str {
        match self {
            Self::Rectangle => "rectangle",
            Self::Ellipse => "ellipse",
            Self::Diamond => "diamond",
        }
    }

    pub fn from_tag(tag: &str) -> Option<Self> {
        [Self::Rectangle, Self::Ellipse, Self::Diamond]
            .into_iter()
            .find(|shape| shape.tag() == tag)
    }
}

/// The color of a node: one of the highlights', or any other.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CanvasColor {
    Highlight(HighlightColor),
    Custom(Color),
}

impl CanvasColor {
    pub fn from_tag(tag: &str) -> Option<Self> {
        let custom = || Color::from_hex(tag).map(Self::Custom);
        HighlightColor::from_tag(tag)
            .map(Self::Highlight)
            .or_else(custom)
    }
}

impl fmt::Display for CanvasColor {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Self::Highlight(color) => f.write_str(color.tag()),
            Self::Custom(color) => color.fmt(f),
        }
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
        let side = |length: f64| (MIN_SIDE..=MAX_SIDE).contains(&length);
        let fits = self.is_on_board() && side(self.w) && side(self.h);
        fits.then_some(()).ok_or(DomainError::InvalidValue)
    }

    /// Whatever its size.
    fn is_on_board(self) -> bool {
        on_board(self.x) && on_board(self.y)
    }
}

/// Not a number is in no range.
fn on_board(place: f64) -> bool {
    (-MAX_PLACE..=MAX_PLACE).contains(&place)
}

/// The text of an arrow. It may be empty.
pub fn check_canvas_label(label: &str) -> Result<(), DomainError> {
    fits(label, MAX_CANVAS_LABEL_UNITS)
}

fn fits(text: &str, limit: usize) -> Result<(), DomainError> {
    let fits = units(text) <= limit;
    fits.then_some(()).ok_or(DomainError::CanvasTextTooLong)
}

/// Whether one list of a save may be this long.
pub fn check_canvas_changes(count: usize) -> Result<(), DomainError> {
    let fits = count <= MAX_CANVAS_CHANGES;
    fits.then_some(()).ok_or(DomainError::InvalidValue)
}

/// Whether the AI may have this many cards on a board.
pub fn check_ai_cards(count: usize) -> Result<(), DomainError> {
    let fits = count <= MAX_AI_CARDS;
    fits.then_some(()).ok_or(DomainError::AiCardsFull)
}

/// Whether the AI may draw this many arrows.
pub fn check_ai_arrows(count: usize) -> Result<(), DomainError> {
    let fits = count <= MAX_AI_ARROWS;
    fits.then_some(()).ok_or(DomainError::AiArrowsFull)
}

#[cfg(test)]
mod tests;
