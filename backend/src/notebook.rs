//! The notebook of a book, as the interface reads and saves it.

use readyomu_domain::{DomainError, check_notebook};

use crate::library::find;
use crate::store::{Store, StoreError};

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

pub fn read(store: &Store, book_id: &str) -> Result<String> {
    let book = find(store, book_id)?;
    store.library.notebook(&book.id).map_err(code)
}

pub fn save(store: &Store, book_id: &str, body: &str) -> Result<()> {
    let book = find(store, book_id)?;
    check_notebook(body).map_err(DomainError::code)?;
    store.library.set_notebook(&book.id, body).map_err(code)
}

fn code(error: StoreError) -> &'static str {
    error.code()
}
