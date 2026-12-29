//! The second side of the split screen: where it is, and what it shows. It is only for
//! looking things up, so it never counts as reading.

use crate::current_book::Span;
use crate::library::{LocationInput, ReadingPosition, ReadingStep, checked, find, location};
use crate::store::{Store, StoreError};

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// `None` if the book was never split.
pub fn read(store: &Store, book_id: &str) -> Result<Option<ReadingPosition>> {
    let book = find(store, book_id)?;
    let saved = store.library.side_place(&book.id).map_err(code)?;
    Ok(saved.map(ReadingPosition::from))
}

pub fn save(store: &Store, book_id: &str, step: ReadingStep) -> Result<()> {
    let book = find(store, book_id)?;
    let (place, _) = checked(step, book.format).ok_or(StoreError::InvalidValue.code())?;
    store.library.set_side_place(&book.id, &place).map_err(code)
}

/// What a side shows, checked, for the AI tools.
pub fn span(
    store: &Store,
    book_id: &str,
    start: &LocationInput,
    end: &LocationInput,
) -> Result<Span> {
    let format = find(store, book_id)?.format;
    let places = location(start, format).zip(location(end, format));
    let (start, end) = places
        .filter(|(start, end)| start <= end)
        .ok_or(StoreError::InvalidValue.code())?;
    Ok(Span { start, end })
}

fn code(error: StoreError) -> &'static str {
    error.code()
}
