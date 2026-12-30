//! The cards the AI writes: what they may hold, how big they are and where a new one goes.

use super::{CanvasRect, fits};
use crate::DomainError;

/// UTF-16 units of a card the AI writes: an idea, not a page.
pub const MAX_AI_CARD_UNITS: usize = 1_000;

const CARD_WIDTH: f64 = 260.0;
const MIN_HEIGHT: f64 = 100.0;
const MAX_HEIGHT: f64 = 700.0;
/// Characters that surely fit in a line of a card, more or less.
const LINE_CHARS: usize = 32;
const LINE_HEIGHT: f64 = 20.0;
/// What is around the text of a card: its edges and the line with the chapter.
const AROUND_TEXT: f64 = 60.0;
/// Between a card and the one it comes from: room for the arrow and its text.
pub(super) const GAP_ACROSS: f64 = 100.0;
/// The least there is around a card.
pub(super) const GAP: f64 = 24.0;

/// A card the AI writes has some visible text.
pub fn check_ai_card(text: &str) -> Result<(), DomainError> {
    if text.trim().is_empty() {
        return Err(DomainError::EmptyCard);
    }
    fits(text, MAX_AI_CARD_UNITS)
}

/// How wide and tall a card is for its text to fit.
pub fn card_size(text: &str) -> (f64, f64) {
    let lines: usize = text.split('\n').map(lines_of).sum();
    let height = lines as f64 * LINE_HEIGHT + AROUND_TEXT;
    (CARD_WIDTH, height.clamp(MIN_HEIGHT, MAX_HEIGHT))
}

/// How many lines a paragraph takes: a word that does not fit goes whole to the next one.
fn lines_of(paragraph: &str) -> usize {
    let (mut lines, mut used) = (1, 0);
    for word in paragraph.split_whitespace() {
        let length = word.chars().count();
        let with_space = if used == 0 { length } else { used + 1 + length };
        if with_space <= LINE_CHARS {
            used = with_space;
            continue;
        }
        lines += usize::from(used > 0) + (length - 1) / LINE_CHARS;
        used = (length - 1) % LINE_CHARS + 1;
    }
    lines
}

/// The free place nearest to the right of `from`, or to the right of everything. `None`
/// when the board has no room.
pub fn free_spot(
    from: Option<CanvasRect>,
    (w, h): (f64, f64),
    taken: &[CanvasRect],
) -> Option<CanvasRect> {
    let (x, y) = match from {
        Some(from) => (from.x + from.w + GAP_ACROSS, from.y),
        None if taken.is_empty() => (-w / 2.0, -h / 2.0),
        None => {
            let right = taken.iter().map(|rect| rect.x + rect.w);
            let top = taken.iter().map(|rect| rect.y);
            let right = right.fold(f64::MIN, f64::max);
            (right + GAP_ACROSS, top.fold(f64::MAX, f64::min))
        }
    };
    nearest_free(CanvasRect { x, y, w, h }, taken)
}

/// `want`, or the free place nearest to it straight up, down or to a side. In whole
/// pixels, so that asking again for the place it gives gives the same one.
pub(super) fn nearest_free(want: CanvasRect, taken: &[CanvasRect]) -> Option<CanvasRect> {
    let (x, y) = (want.x.round(), want.y.round());
    let beside = taken.iter().flat_map(|other| {
        let below = (other.y + other.h + GAP).ceil();
        let above = (other.y - want.h - GAP).floor();
        let right = (other.x + other.w + GAP).ceil();
        let left = (other.x - want.w - GAP).floor();
        [(x, below), (x, above), (right, y), (left, y)]
    });
    let mut places: Vec<_> = std::iter::once((x, y)).chain(beside).collect();
    let distance = |place: &(f64, f64)| (place.0 - x).abs() + (place.1 - y).abs();
    // Below comes before above at the same distance: the sort keeps the order.
    places.sort_by(|a, b| distance(a).total_cmp(&distance(b)));
    let spots = places.into_iter().map(|(x, y)| CanvasRect { x, y, ..want });
    let mut inside = spots.filter(|spot| spot.is_on_board());
    inside.find(|spot| taken.iter().all(|other| is_apart(spot, other)))
}

/// Whether there is at least `GAP` between them.
fn is_apart(a: &CanvasRect, b: &CanvasRect) -> bool {
    a.x + a.w + GAP <= b.x
        || b.x + b.w + GAP <= a.x
        || a.y + a.h + GAP <= b.y
        || b.y + b.h + GAP <= a.y
}

#[cfg(test)]
mod tests;
