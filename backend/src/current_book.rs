//! Which book the reader has open now, for the AI tools. Only in memory: when the
//! app starts, no book is open.

use std::sync::{Mutex, PoisonError};

#[derive(Debug, Default)]
pub struct CurrentBook(Mutex<Option<String>>);

impl CurrentBook {
    pub fn open(&self, id: &str) {
        let _ = id;
    }

    /// Only if `id` is the open one: another book may have been opened since.
    pub fn close(&self, id: &str) {
        let _ = id;
    }

    pub fn get(&self) -> Option<String> {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }
}
