//! A freehand stroke on the board of a book.

use super::on_board;
use crate::{Color, DomainError};

/// Strokes of one book. With more on screen at once, moving the board is not smooth.
pub const MAX_CANVAS_STROKES: usize = 2_000;
/// Points of one stroke: a longer one goes on in another.
pub const MAX_STROKE_POINTS: usize = 2_000;
/// Points of all the strokes of one book.
pub const MAX_CANVAS_POINTS: usize = 200_000;
const MIN_SIZE: f64 = 1.0;
const MAX_SIZE: f64 = 100.0;
/// The last moment a JavaScript date reaches.
const MAX_DRAWN_AT: i64 = 8_640_000_000_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StrokeTool {
    Pen,
    /// Wide, and lets what is under it through.
    Marker,
}

impl StrokeTool {
    pub const fn tag(self) -> &'static str {
        match self {
            Self::Pen => "pen",
            Self::Marker => "marker",
        }
    }

    pub fn from_tag(tag: &str) -> Option<Self> {
        [Self::Pen, Self::Marker]
            .into_iter()
            .find(|tool| tool.tag() == tag)
    }

    /// A pen without a color writes in the one that reads on the board. A marker has its own.
    pub fn check_color(self, color: Option<Color>) -> Result<(), DomainError> {
        let fits = self == Self::Pen || color.is_some();
        fits.then_some(()).ok_or(DomainError::InvalidColor)
    }
}

/// Where a stroke goes and how wide it is, on the board.
#[derive(Debug, Clone, PartialEq)]
pub struct StrokeShape {
    size: f64,
    points: Vec<f64>,
    pressures: Option<Vec<f64>>,
}

impl StrokeShape {
    /// `points` are x, y, x, y… and `pressures`, one for each, only come from a real pen.
    /// Finer than what shows is rounded away.
    pub fn new(
        size: f64,
        points: Vec<f64>,
        pressures: Option<Vec<f64>>,
    ) -> Result<Self, DomainError> {
        // Not a number is in no range.
        let count = points.len() / 2;
        let whole = points.len().is_multiple_of(2) && (1..=MAX_STROKE_POINTS).contains(&count);
        let pressed = pressures.as_ref().is_none_or(|all| {
            all.len() == count && all.iter().all(|pressure| (0.0..=1.0).contains(pressure))
        });
        let fits = (MIN_SIZE..=MAX_SIZE).contains(&size)
            && whole
            && points.iter().all(|place| on_board(*place))
            && pressed;
        if !fits {
            return Err(DomainError::InvalidValue);
        }
        Ok(Self {
            size,
            points: rounded(points, 10.0),
            pressures: pressures.map(|all| rounded(all, 100.0)),
        })
    }

    pub fn size(&self) -> f64 {
        self.size
    }

    pub fn points(&self) -> &[f64] {
        &self.points
    }

    pub fn pressures(&self) -> Option<&[f64]> {
        self.pressures.as_deref()
    }

    /// How many places it goes through.
    pub fn len(&self) -> usize {
        self.points.len() / 2
    }

    pub fn is_empty(&self) -> bool {
        self.points.is_empty()
    }
}

fn rounded(mut values: Vec<f64>, parts: f64) -> Vec<f64> {
    for value in &mut values {
        *value = (*value * parts).round() / parts;
    }
    values
}

/// When a stroke was drawn, in milliseconds, which is also its order on the board.
pub fn check_drawn_at(drawn_at: i64) -> Result<(), DomainError> {
    let fits = (0..=MAX_DRAWN_AT).contains(&drawn_at);
    fits.then_some(()).ok_or(DomainError::InvalidValue)
}

/// Whether a board with this many strokes, and points in all of them, is still allowed.
pub fn check_drawing_size(strokes: usize, points: usize) -> Result<(), DomainError> {
    let fits = strokes <= MAX_CANVAS_STROKES && points <= MAX_CANVAS_POINTS;
    fits.then_some(()).ok_or(DomainError::CanvasFull)
}

#[cfg(test)]
mod tests;
