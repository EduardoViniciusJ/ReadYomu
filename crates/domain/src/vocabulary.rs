//! A word the user saved to study, with the sentence it was in.

use crate::DomainError;
use crate::invisible::is_hidden;

/// UTF-16 units, like `length` in JavaScript.
pub const MAX_WORD_UNITS: usize = 80;
pub const MAX_SENTENCE_UNITS: usize = 1000;
pub const MAX_TRANSLATION_UNITS: usize = 1000;

/// The word or short expression as it is kept: without the punctuation around it.
pub fn check_word(word: &str) -> Result<String, DomainError> {
    let line = one_line(word);
    let word = line.trim_matches(is_around_a_word);
    if !word.chars().any(char::is_alphabetic) {
        Err(DomainError::InvalidWord)
    } else if word.encode_utf16().count() > MAX_WORD_UNITS {
        Err(DomainError::WordTooLong)
    } else {
        Ok(word.to_owned())
    }
}

/// What tells two words apart in the list: "Casa" and "casa" are one.
pub fn word_key(word: &str) -> String {
    word.to_lowercase()
}

/// One line; empty when the sentence is not known.
pub fn check_sentence(sentence: &str) -> Result<String, DomainError> {
    at_most(
        sentence,
        MAX_SENTENCE_UNITS,
        DomainError::WordSentenceTooLong,
    )
}

/// One line; empty when there is no translation.
pub fn check_translation(translation: &str) -> Result<String, DomainError> {
    at_most(
        translation,
        MAX_TRANSLATION_UNITS,
        DomainError::WordTranslationTooLong,
    )
}

fn at_most(text: &str, units: usize, too_long: DomainError) -> Result<String, DomainError> {
    let line = one_line(text);
    if line.encode_utf16().count() > units {
        Err(too_long)
    } else {
        Ok(line)
    }
}

/// Single spaces, and nothing the user would not see: book text is full of soft hyphens.
fn one_line(text: &str) -> String {
    let words = text.split_whitespace().map(|word| {
        let shown = word.chars().filter(|c| !is_hidden(*c));
        shown.collect::<String>()
    });
    let words: Vec<String> = words.filter(|word| !word.is_empty()).collect();
    words.join(" ")
}

/// Punctuation and blanks. `+` and `#` stay: they end names such as `C++`.
fn is_around_a_word(c: char) -> bool {
    c.is_whitespace()
        || (c.is_ascii_punctuation() && !matches!(c, '+' | '#'))
        || "“”‘’‚„«»‹›…—–―¿¡。、，．！？；：「」『』（）【】·•".contains(c)
}

mod anki;
#[cfg(test)]
mod tests;

pub use anki::{Card, anki_file};
