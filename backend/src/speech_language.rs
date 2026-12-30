//! The language a book is in, to read it aloud and to translate it: the one the user
//! said or, from samples of its text, the one of the domain rule.

use crate::store::{Book, Store, StoreError};

/// Book ids are UUIDs; anything much longer is not one.
const MAX_BOOK_ID_LEN: usize = 64;

/// Samples of a book, and how long each may be, in characters.
pub const MAX_SAMPLES: usize = 6;
pub const SAMPLE_CHARS: usize = 2_000;

/// Pieces of text from along the book, away from its first pages when it has
/// enough: title pages and notices are often in another language.
pub fn samples<'a>(segments: &[&'a str]) -> Vec<&'a str> {
    let texts: Vec<(&'a str, usize)> = segments
        .iter()
        .filter(|text| !text.trim().is_empty())
        .map(|text| (*text, text.chars().count()))
        .collect();
    let total: usize = texts.iter().map(|(_, chars)| chars).sum();
    let start = if total > MAX_SAMPLES * SAMPLE_CHARS {
        total / 10
    } else {
        0
    };
    let step = (total - start) / MAX_SAMPLES;
    let mut taken: Vec<&'a str> = Vec::new();
    for n in 0..MAX_SAMPLES {
        let Some(sample) = sample_at(&texts, start + n * step) else {
            break;
        };
        // Long pages of a short book may hold more than one position.
        if !taken.iter().any(|other| std::ptr::eq(*other, sample)) {
            taken.push(sample);
        }
    }
    taken
}

/// Up to [`SAMPLE_CHARS`] of the text that holds the character `position` of the book.
fn sample_at<'a>(texts: &[(&'a str, usize)], mut position: usize) -> Option<&'a str> {
    for &(text, chars) in texts {
        if position < chars {
            let from = position.min(chars.saturating_sub(SAMPLE_CHARS));
            let at = |n| text.char_indices().nth(n).map_or(text.len(), |(i, _)| i);
            return Some(&text[at(from)..at(from + SAMPLE_CHARS)]);
        }
        position -= chars;
    }
    None
}

/// The primary tag of the book's language, or the stable code of why not.
pub fn book_language(store: &Store, book_id: &str) -> Result<Option<String>, &'static str> {
    let book = known_book(store, book_id)?;
    let chosen = store.library.book_language_choice(&book.id);
    if let Some(chosen) = chosen.map_err(|error| error.code())? {
        return Ok(Some(chosen));
    }
    let segments = store.content.segments(&book.id);
    let segments = segments.map_err(|error| error.code())?;
    let texts: Vec<&str> = segments.iter().map(|s| s.text.as_str()).collect();
    let declared = book.language.as_deref();
    Ok(readyomu_domain::book_language(declared, &samples(&texts)))
}

/// Keeps what the user says the book is in, already checked; `None` forgets it.
pub fn choose_book_language(
    store: &Store,
    book_id: &str,
    language: Option<&str>,
) -> Result<(), &'static str> {
    let book = known_book(store, book_id)?;
    let saved = store.library.set_book_language_choice(&book.id, language);
    saved.map_err(|error| error.code())
}

/// A book that is in the library.
fn known_book(store: &Store, book_id: &str) -> Result<Book, &'static str> {
    if book_id.len() > MAX_BOOK_ID_LEN {
        return Err(StoreError::NotFound.code());
    }
    let book = store.library.book(book_id).map_err(|error| error.code())?;
    if book.removed {
        return Err(StoreError::NotFound.code());
    }
    Ok(book)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pages(count: usize, text: impl Fn(usize) -> String) -> Vec<String> {
        (0..count).map(text).collect()
    }

    fn sampled(pages: &[String]) -> Vec<&str> {
        let pages: Vec<&str> = pages.iter().map(String::as_str).collect();
        samples(&pages)
    }

    #[test]
    fn a_long_book_gives_a_few_short_samples() {
        // Two bytes per character: a sample is cut between characters.
        let book = pages(100, |_| "é ".repeat(SAMPLE_CHARS));
        let taken = sampled(&book);
        assert_eq!(taken.len(), MAX_SAMPLES);
        assert!(
            taken
                .iter()
                .all(|sample| sample.chars().count() == SAMPLE_CHARS)
        );
    }

    #[test]
    fn the_first_pages_of_a_long_book_are_left_out() {
        let book = pages(100, |n| {
            let part = if n < 5 { "front" } else { "body" };
            format!("{part} {n} ").repeat(50)
        });
        let taken = sampled(&book);
        assert!(!taken.is_empty());
        assert!(taken.iter().all(|sample| sample.starts_with("body")));
    }

    #[test]
    fn a_short_book_gives_what_it_has_and_skips_empty_pages() {
        let book = vec![String::new(), "Only page.".to_owned(), "   ".to_owned()];
        assert_eq!(sampled(&book), ["Only page."]);
        assert!(sampled(&[]).is_empty());
    }
}
