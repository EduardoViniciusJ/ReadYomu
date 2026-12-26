//! The notebook of a book: one free text the user writes about it.

use crate::DomainError;

/// UTF-16 units, like `length` in JavaScript.
pub const MAX_NOTEBOOK_UNITS: usize = 100_000;

/// Any text up to the limit: an empty one is how the user clears the notebook.
pub fn check_notebook(text: &str) -> Result<(), DomainError> {
    let fits = text.encode_utf16().count() <= MAX_NOTEBOOK_UNITS;
    fits.then_some(()).ok_or(DomainError::NotebookTooLong)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_and_blank_texts_are_kept() {
        assert_eq!(check_notebook(""), Ok(()));
        assert_eq!(check_notebook("  \n"), Ok(()));
    }

    #[test]
    fn limit_counts_utf16_units() {
        assert_eq!(check_notebook(&"a".repeat(MAX_NOTEBOOK_UNITS)), Ok(()));
        let over = Err(DomainError::NotebookTooLong);
        assert_eq!(check_notebook(&"a".repeat(MAX_NOTEBOOK_UNITS + 1)), over);
        // An emoji counts as two.
        assert_eq!(
            check_notebook(&"😀".repeat(MAX_NOTEBOOK_UNITS / 2 + 1)),
            over
        );
    }
}
