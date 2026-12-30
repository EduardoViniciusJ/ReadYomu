//! Reads the files of a StarDict dictionary. They come from anywhere: nothing in them is
//! trusted, and only plain text comes out.

mod article;
mod index;
mod info;
mod text;

pub use article::{Article, MAX_ARTICLE_BYTES, read_article};
pub use index::{Item, MAX_ARTICLES, parse_index, parse_synonyms};
pub use info::{Header, MAX_WORDS, parse_info};
pub use text::tidy;

/// Why a dictionary is refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StarDictError {
    /// The chosen file is something else.
    NotStarDict,
    /// Something the dictionary needs is not there.
    Incomplete,
    TooLarge,
    /// The files do not agree with each other.
    Corrupted,
}

impl StarDictError {
    /// Stable code the interface translates. Never rename one.
    pub const fn code(self) -> &'static str {
        match self {
            Self::NotStarDict => "dictionary_not_stardict",
            Self::Incomplete => "dictionary_incomplete",
            Self::TooLarge => "dictionary_too_large",
            Self::Corrupted => "dictionary_corrupted",
        }
    }
}
