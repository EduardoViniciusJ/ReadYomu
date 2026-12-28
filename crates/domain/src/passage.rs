//! Finds a passage the AI quotes in the text of a book, to highlight it (T67).
//!
//! What the AI types differs a little from the book: white space, case, accents and the
//! kind of quotes do not count, as in the search. Neither do invisible characters, and a
//! ligature is the same as its letters.

use icu_normalizer::DecomposingNormalizerBorrowed;

use crate::search::fold_char;
use crate::{DomainError, Location, is_space};

/// Characters of each text the AI quotes. A longer passage is told by its first and its
/// last words.
pub const MAX_PASSAGE_CHARS: usize = 2_000;

/// A passage in the text of the book. In every format, also in a PDF, the offsets count
/// UTF-16 units of the text of the segment.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TextSpan {
    pub start: Location,
    pub end: Location,
}

impl TextSpan {
    /// Where it ends inside `segment`, one of its own: past any text if it goes on.
    pub fn end_in(&self, segment: u32) -> u32 {
        if segment == self.end.segment {
            self.end.offset
        } else {
            u32::MAX
        }
    }
}

/// What to look for, as letters without white space.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PassageQuery {
    text: String,
    until: Option<String>,
}

impl PassageQuery {
    /// `until`: the last words of the passage, when `text` is only its beginning.
    pub fn parse(text: &str, until: Option<&str>) -> Result<Self, DomainError> {
        Ok(Self {
            text: quoted(text)?,
            until: until.map(quoted).transpose()?,
        })
    }
}

fn quoted(text: &str) -> Result<String, DomainError> {
    if text.chars().count() > MAX_PASSAGE_CHARS {
        return Err(DomainError::PassageTooLong);
    }
    let mut letters = Letters::default();
    letters.add(0, text);
    let found = !letters.text.is_empty();
    found
        .then_some(letters.text)
        .ok_or(DomainError::EmptyPassage)
}

/// Feed it the segments in order. A passage may start in one and end in another.
pub struct PassageSearch {
    query: PassageQuery,
    letters: Letters,
}

impl PassageSearch {
    pub fn new(query: PassageQuery) -> Self {
        Self {
            query,
            letters: Letters::default(),
        }
    }

    pub fn feed(&mut self, segment: u32, text: &str) {
        self.letters.add(segment, text);
    }

    /// Every place, in reading order. Those of a text alone do not overlap. With the last
    /// words, each beginning before them is a place: only the AI can tell which one it meant.
    pub fn finish(self) -> Vec<TextSpan> {
        let PassageQuery { text, until } = &self.query;
        let mut spans = Vec::new();
        let mut from = 0;
        let mut last_words = None;
        while let Some(begin) = self.letters.find(text, from) {
            from = begin + text.len();
            let mut end = from;
            if let Some(until) = until {
                // They may be the end of the first words, but not end before them.
                let least = end.saturating_sub(until.len()).max(begin);
                // The ones of the beginning before, if they are not behind this one.
                let next = last_words.filter(|at| *at >= least);
                last_words = next.or_else(|| self.letters.find(until, least));
                // Without them from here on, no later beginning has them either.
                let Some(at) = last_words else { break };
                end = at + until.len();
            }
            spans.push(self.letters.span(begin, end));
        }
        spans
    }
}

/// The text of the segments, one after the other, folded and without white space, and
/// where each part of it came from.
#[derive(Default)]
struct Letters {
    text: String,
    /// The UTF-16 unit, in its segment, of the character that gave each byte of `text`.
    units: Vec<u32>,
    /// Whether the word before each byte of `text` goes on in it.
    joined: Vec<bool>,
    /// Where each word ends: the byte in `text` and the unit in its segment.
    word_ends: Vec<(usize, u32)>,
    /// The byte where each segment with text begins, and its number.
    segments: Vec<(usize, u32)>,
}

impl Letters {
    fn add(&mut self, segment: u32, text: &str) {
        let nfd = DecomposingNormalizerBorrowed::new_nfd();
        let begin = self.text.len();
        let mut unit = 0;
        let mut before = None;
        let mut chars = text.chars().peekable();
        while let Some(c) = chars.next() {
            if is_space(c) {
                self.end_word(begin, unit);
                before = None;
            } else if !is_invisible(c) {
                let at = self.text.len();
                match ligature(c) {
                    Some(letters) => self.text.push_str(letters),
                    None => fold_char(&nfd, c, &mut self.text),
                }
                self.units.resize(self.text.len(), unit);
                self.joined.resize(self.text.len(), true);
                // An accent of its own leaves nothing.
                if let Some(joined) = self.joined.get_mut(at) {
                    *joined = before.is_some_and(|b| goes_on(b, c, chars.peek().copied()));
                    before = Some(c);
                }
            }
            unit += c.len_utf16() as u32;
        }
        self.end_word(begin, unit);
        if self.text.len() > begin {
            self.segments.push((begin, segment));
        }
    }

    /// Only the first white space after a word ends it.
    fn end_word(&mut self, segment_begin: usize, unit: u32) {
        let at = self.text.len();
        let ended = self.word_ends.last().map_or(0, |(end, _)| *end);
        if at > ended.max(segment_begin) {
            self.word_ends.push((at, unit));
        }
    }

    /// The next place of `wanted` made of whole words.
    fn find(&self, wanted: &str, mut from: usize) -> Option<usize> {
        while !self.text.is_char_boundary(from) {
            from += 1;
        }
        let is_edge = |at: usize| !self.joined.get(at).is_some_and(|joined| *joined);
        let step = wanted.chars().next()?.len_utf8();
        loop {
            let at = from + self.text[from..].find(wanted)?;
            if is_edge(at) && is_edge(at + wanted.len()) {
                return Some(at);
            }
            from = at + step;
        }
    }

    fn span(&self, begin: usize, end: usize) -> TextSpan {
        TextSpan {
            start: Location {
                segment: self.segment(begin),
                offset: self.units[begin],
            },
            end: Location {
                segment: self.segment(end - 1),
                offset: self.end_unit(end),
            },
        }
    }

    fn segment(&self, byte: usize) -> u32 {
        let after = self.segments.partition_point(|(begin, _)| *begin <= byte);
        self.segments[after - 1].1
    }

    /// The end of the character before `byte`, with the accents that follow it.
    fn end_unit(&self, byte: usize) -> u32 {
        let last = self.units[byte - 1];
        let next = self.word_ends.partition_point(|(end, _)| *end < byte);
        let (word_end, unit) = self.word_ends[next];
        let rest = self.units[byte..word_end].iter();
        rest.copied().find(|unit| *unit > last).unwrap_or(unit)
    }
}

/// Characters a page has but does not show: where a word may break, and joiners.
fn is_invisible(c: char) -> bool {
    matches!(c, '\u{AD}' | '\u{200B}'..='\u{200D}' | '\u{2060}')
}

/// The letters a PDF may draw as one character.
fn ligature(c: char) -> Option<&'static str> {
    Some(match c {
        '\u{FB00}' => "ff",
        '\u{FB01}' => "fi",
        '\u{FB02}' => "fl",
        '\u{FB03}' => "ffi",
        '\u{FB04}' => "ffl",
        '\u{FB05}' | '\u{FB06}' => "st",
        _ => return None,
    })
}

/// Whether a word goes on from `before` to `c`, with no white space between them. A heading
/// may touch its paragraph ("OneIt was") and a word, the number of its footnote.
fn goes_on(before: char, c: char, next: Option<char>) -> bool {
    if before.is_numeric() && c.is_numeric() {
        return true;
    }
    let is_letter = |c: char| c.is_alphabetic() && !is_without_spaces(c);
    let is_lower = |c: char| c.is_lowercase();
    let is_new_start = c.is_uppercase() && (is_lower(before) || next.is_some_and(is_lower));
    is_letter(before) && is_letter(c) && !is_new_start
}

/// Scripts that do not put spaces between words: any character may start or end one.
fn is_without_spaces(c: char) -> bool {
    matches!(c,
        '\u{E00}'..='\u{EFF}' // Thai, Lao
        | '\u{1000}'..='\u{109F}' // Burmese
        | '\u{1780}'..='\u{17FF}' // Khmer
        | '\u{3040}'..='\u{30FF}' | '\u{31F0}'..='\u{31FF}' // Japanese
        | '\u{3400}'..='\u{9FFF}' | '\u{F900}'..='\u{FAFF}' // Chinese characters
        | '\u{20000}'..='\u{3FFFF}')
}

/// Whether two texts of the same page of a PDF have the same letters and digits. The two
/// libraries that read it differ in hyphens, ligatures and spaces.
pub fn same_letters(a: &str, b: &str) -> bool {
    let nfkd = DecomposingNormalizerBorrowed::new_nfkd();
    let letters = |text: &str| -> String {
        let plain = nfkd.normalize(text);
        let letters = plain.chars().filter(|c| c.is_alphanumeric());
        letters.flat_map(char::to_lowercase).collect()
    };
    let a = letters(a);
    !a.is_empty() && a == letters(b)
}

#[cfg(test)]
mod tests;
