//! How the reading of a book is, as the window shows it.

use serde::Serialize;

use super::Count;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OcrState {
    /// The book has no scanned pages.
    None,
    /// It has, and nobody asked to read them.
    Unread,
    Queued,
    Reading,
    /// The user cancelled.
    Stopped,
    /// All that could be read. `failed` has the pages that could not.
    Finished,
    LanguageMissing,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrStatus {
    pub book_id: String,
    pub state: OcrState,
    #[serde(flatten)]
    pub count: Count,
    /// The one it is read in or, in `LanguageMissing`, the one of the book, if known.
    pub language: Option<String>,
    /// Another language that would read it, missing accents.
    pub stand_in: Option<String>,
    /// Why, in `Failed`.
    pub code: Option<&'static str>,
}

impl OcrStatus {
    /// Of a book with nothing read.
    pub(super) fn new(book_id: &str, total: u32) -> Self {
        Self {
            book_id: book_id.to_owned(),
            state: OcrState::None,
            count: Count {
                total,
                ..Count::default()
            },
            language: None,
            stand_in: None,
            code: None,
        }
    }
}
