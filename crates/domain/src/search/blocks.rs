//! What the index of the whole library needs: the text in overlapping blocks and
//! the trigrams of a query. The index only tells where to look; `BookSearch` still
//! decides what is a hit.

use std::collections::BTreeSet;

use super::{SearchQuery, fold};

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
pub fn blocks(text: &str) -> Vec<Block> {
    let folded = fold(text);
    let mut blocks = Vec::new();
    let mut begin = 0;
    while begin < folded.text.len() {
        let end = forward(&folded.text, begin, BLOCK_CHARS);
        let (from, to) = folded.span(begin, end);
        blocks.push(Block {
            folded: folded.text[begin..end].to_owned(),
            from,
            to,
        });
        if end == folded.text.len() {
            break;
        }
        begin = forward(&folded.text, begin, BLOCK_CHARS - OVERLAP_CHARS);
    }
    blocks
}

/// The byte `chars` characters after `at`, or the end of the text.
fn forward(text: &str, at: usize, chars: usize) -> usize {
    let mut rest = text[at..].char_indices();
    rest.nth(chars).map_or(text.len(), |(bytes, _)| at + bytes)
}

impl SearchQuery {
    /// Every group of three characters of the query: a block without one of them does
    /// not have the query. `None` when the query is too short to have any.
    pub fn trigrams(&self) -> Option<Vec<String>> {
        let chars: Vec<char> = self.start().chars().collect();
        let trigrams: BTreeSet<String> = chars
            .windows(3)
            // SQLite ends a text at this character.
            .filter(|trigram| !trigram.contains(&'\0'))
            .map(|trigram| trigram.iter().collect())
            .collect();
        (!trigrams.is_empty()).then(|| trigrams.into_iter().collect())
    }

    /// Whether a piece of the original text may have the query. Cheaper than reading
    /// the whole segment, and never `false` for a block that has it.
    pub fn may_be_in(&self, piece: &str) -> bool {
        fold(piece).text.contains(self.start())
    }

    /// What surely fits in the overlap of two blocks. Folding makes some characters
    /// three, so a query may be longer than that.
    fn start(&self) -> &str {
        &self.0[..forward(&self.0, 0, OVERLAP_CHARS)]
    }
}

#[cfg(test)]
#[path = "blocks_tests.rs"]
mod tests;
