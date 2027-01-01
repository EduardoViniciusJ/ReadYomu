//! Tells the AI which pages of an answer were read by OCR: their words may be wrong.

use std::{collections::HashSet, ops::Range};

use readyomu_domain::HighlightAnchor;
use serde_json::{Value, json};

use super::context::{Answer, Reading};
use crate::store::Passage;

/// Goes once in an answer with text of scanned pages.
const NOTICE: &str = "These pages were scanned and their text was read from the picture by \
OCR: some words may be wrong. When a word looks wrong, tell the user so instead of quoting \
it as certain.";
/// Between two parts of the book.
const GAP: &str = "\n\n";

/// Text of the book that knows the segment each part of it comes from.
pub struct BookText {
    pub text: String,
    /// The bytes of `text` each segment has.
    parts: Vec<(u32, Range<usize>)>,
}

impl BookText {
    /// The parts with text, a blank line between them.
    pub fn join(segments: Vec<(u32, String)>) -> Self {
        let (mut text, mut parts) = (String::new(), Vec::new());
        for (segment, part) in segments.iter().filter(|(_, part)| !part.is_empty()) {
            if !text.is_empty() {
                text.push_str(GAP);
            }
            let start = text.len();
            text.push_str(part);
            parts.push((*segment, start..text.len()));
        }
        Self { text, parts }
    }

    /// Adds to `answer` the scanned pages of `piece`, cut from the character `start`.
    pub fn mark(
        &self,
        reading: &Reading,
        answer: &mut Value,
        start: usize,
        piece: &str,
    ) -> Answer<()> {
        let begin = self.text.char_indices().nth(start);
        let begin = begin.map_or(self.text.len(), |(at, _)| at);
        let end = begin + piece.len();
        let inside = |part: &Range<usize>| part.start < end && begin < part.end;
        let shown = self.parts.iter().filter(|(_, part)| inside(part));
        let shown: HashSet<u32> = shown.map(|(segment, _)| *segment).collect();
        mark(reading, answer, |page| shown.contains(&page))
    }
}

/// The same, for the pages these passages quote.
pub fn mark_quotes<'a>(
    reading: &Reading,
    answer: &mut Value,
    passages: impl IntoIterator<Item = &'a Passage>,
) -> Answer<()> {
    let quoted: HashSet<u32> = passages.into_iter().flat_map(pages).collect();
    mark(reading, answer, |page| quoted.contains(&page))
}

/// The pages of a PDF a passage covers; none in the other formats, which have no OCR.
fn pages(passage: &Passage) -> Vec<u32> {
    match &passage.anchor {
        HighlightAnchor::Pdf { parts } => parts.iter().map(|part| part.page).collect(),
        _ => Vec::new(),
    }
}

/// Adds to `answer` the pages read by OCR that `is_in` it; nothing when there is none.
pub fn mark(reading: &Reading, answer: &mut Value, is_in: impl Fn(u32) -> bool) -> Answer<()> {
    let mut pages = reading.scanned()?;
    pages.retain(|page| is_in(*page));
    if !pages.is_empty() {
        let numbers: Vec<u32> = pages.iter().map(|page| page + 1).collect();
        answer["scannedPages"] = json!({ "pages": numbers, "notice": NOTICE });
    }
    Ok(())
}
