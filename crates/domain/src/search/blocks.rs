//! What the index of the whole library needs: the text in overlapping blocks and
//! the trigrams of a query. The index only tells where to look; `BookSearch` still
//! decides what is a hit.

use super::SearchQuery;

/// Folded characters of a block.
pub const BLOCK_CHARS: usize = 2_500;
/// Folded characters a block shares with the next one, so that a phrase is never
/// cut in both.
pub const OVERLAP_CHARS: usize = 200;

/// A piece of a segment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Block {
    /// Folded like a query.
    pub folded: String,
    /// Where it is in the original text, in bytes.
    pub from: usize,
    pub to: usize,
}

/// The text in blocks, in order. An empty text has none.
pub fn blocks(_text: &str) -> Vec<Block> {
    Vec::new()
}

impl SearchQuery {
    /// Every group of three characters of the query: a block without one of them does
    /// not have the query. `None` when the query is too short to have any.
    pub fn trigrams(&self) -> Option<Vec<String>> {
        None
    }

    /// Whether a piece of the original text may have the query. Cheaper than reading
    /// the whole segment, and never `false` for a block that has it.
    pub fn may_be_in(&self, _piece: &str) -> bool {
        false
    }
}

#[cfg(test)]
#[path = "blocks_tests.rs"]
mod tests;
