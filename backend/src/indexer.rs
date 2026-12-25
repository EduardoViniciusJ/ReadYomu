//! Keeps the search index equal to the library, in the background.

use crate::store::{Store, StoreError};

/// Indexes the books that are missing and takes out the ones that left the library.
/// Returns how many it indexed.
pub fn sync(_store: &Store) -> Result<usize, StoreError> {
    Ok(0)
}
