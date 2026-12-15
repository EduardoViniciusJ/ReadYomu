use readyomu_domain::stats::DaySeconds;

use super::{Library, StoreError};

/// Reading of one day, all books together.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DayTotal {
    pub day: i64,
    pub seconds: u64,
    pub pages: f64,
}

/// Everything the user read of one book.
#[derive(Debug, Clone, PartialEq)]
pub struct BookPace {
    pub book_id: String,
    pub seconds: u64,
    pub advance: f64,
    pub progress: f64,
}

impl Library {
    /// Adds reading time and how far the book went since the last call. `pages`
    /// is the size of the book; `parts` goes from the older day to the newer.
    pub fn add_reading(
        &self,
        _book_id: &str,
        _parts: &[DaySeconds],
        _pages: f64,
    ) -> Result<(), StoreError> {
        Ok(())
    }

    /// The days with reading, in order, including the ones of deleted books.
    pub fn reading_days(&self) -> Result<Vec<DayTotal>, StoreError> {
        Ok(Vec::new())
    }

    /// The books in the library that have reading time.
    pub fn reading_pace(&self) -> Result<Vec<BookPace>, StoreError> {
        Ok(Vec::new())
    }
}
