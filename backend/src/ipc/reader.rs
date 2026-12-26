//! What the reader tells the app for the AI tools (T35): the text the user
//! selected. It is kept in memory only, never saved.

use readyomu_protocol::MAX_RESPONSE_CHARS;
use serde::Deserialize;
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::current_book::{CurrentBook, Selection, Span};
use crate::library::{self, LocationInput};
use crate::store::{Database, Store, StoreError};

/// A selection as the window sends it. Checked before it is kept.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SelectionInput {
    pub start: LocationInput,
    pub end: LocationInput,
    /// Used only for a PDF, whose text on screen is not the one Rust extracted.
    pub text: String,
    /// The window cut `text` to the limit.
    #[serde(default)]
    pub truncated: bool,
}

/// What the user selected in the open book now; `None` when nothing is. A
/// selection in another book is ignored. The old one goes first: a refused
/// selection leaves nothing behind.
#[tauri::command(async)]
pub fn set_reader_selection<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    current: State<'_, CurrentBook>,
    book_id: String,
    selection: Option<SelectionInput>,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    library::check_id(&book_id)?;
    current.select(&book_id, None);
    let selection = match selection {
        Some(input) => Some(checked(store(&database)?, &book_id, input)?),
        None => None,
    };
    current.select(&book_id, selection);
    Ok(())
}

/// The places fit the book and are in order; the text is not too long.
fn checked(store: &Store, id: &str, input: SelectionInput) -> Result<Selection, &'static str> {
    let invalid = StoreError::InvalidValue.code();
    let format = library::find(store, id)?.format;
    let start = library::location(&input.start, format).ok_or(invalid)?;
    let end = library::location(&input.end, format).ok_or(invalid)?;
    if end < start || input.text.chars().count() > MAX_RESPONSE_CHARS {
        return Err(invalid);
    }
    Ok(Selection {
        span: Span { start, end },
        text: input.text,
        truncated: input.truncated,
    })
}
