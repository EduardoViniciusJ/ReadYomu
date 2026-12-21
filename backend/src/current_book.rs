//! Which book the reader has open now, for the AI tools. Only in memory: when the
//! app starts, no book is open.

use std::sync::{Mutex, MutexGuard, PoisonError};

#[derive(Debug, Default)]
pub struct CurrentBook(Mutex<Option<String>>);

impl CurrentBook {
    pub fn open(&self, id: &str) {
        *self.lock() = Some(id.to_owned());
    }

    /// Only if `id` is the open one: another book may have been opened since.
    pub fn close(&self, id: &str) {
        let mut current = self.lock();
        if current.as_deref() == Some(id) {
            *current = None;
        }
    }

    pub fn get(&self) -> Option<String> {
        self.lock().clone()
    }

    /// A plain value: a panic while holding it leaves nothing half done.
    fn lock(&self) -> MutexGuard<'_, Option<String>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
