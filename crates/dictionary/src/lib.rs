//! The senses of a word: one format for every source, online or offline.

mod choose;
mod key;
pub mod stardict;

pub use choose::choose;
pub use key::{MAX_WORD_BYTES, word_key};
use serde::{Deserialize, Serialize};

/// What one source says about a word.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WordSenses {
    pub word: String,
    /// The base form, only when it is another one: `go` for `went`.
    pub base: Option<String>,
    pub credit: Credit,
    pub entries: Vec<Entry>,
    /// The sense to point out, when the source can tell.
    pub chosen: Option<Chosen>,
}

/// Who the senses come from, to be shown with them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Credit {
    pub name: String,
    pub license: Option<String>,
    pub url: Option<String>,
}

/// The senses of the word in one part of speech.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    /// The part of speech, such as `noun`.
    pub pos: Option<String>,
    /// The pronunciation.
    pub ipa: Option<String>,
    pub senses: Vec<Sense>,
    /// Free text of a dictionary that does not separate its senses.
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Sense {
    /// The word in the language of the user.
    pub text: String,
    /// Tells this sense from the others.
    pub hint: Option<String>,
    /// Where it is said this way, such as `BR`.
    pub region: Option<String>,
}

/// Positions in `entries` and in its `senses`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Chosen {
    pub entry: usize,
    pub sense: usize,
}
