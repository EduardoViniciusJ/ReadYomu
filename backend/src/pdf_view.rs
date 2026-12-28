//! How the pages of a PDF are shown, as the interface reads and saves it.

use readyomu_domain::{BookFormat, DomainError, PdfView};

use crate::library::find;
use crate::store::{Store, StoreError};

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// Everything off for a book whose pages were never arranged.
pub fn read(store: &Store, book_id: &str) -> Result<PdfView> {
    let book = find(store, book_id)?;
    if book.format != BookFormat::Pdf {
        return Err(DomainError::InvalidPdfView.code());
    }
    let saved = store.library.pdf_view(&book.id).map_err(code)?;
    Ok(saved.unwrap_or_default())
}

pub fn save(store: &Store, book_id: &str, view: &PdfView) -> Result<()> {
    let book = find(store, book_id)?;
    let checked = view.check(book.format, book.page_count);
    checked.map_err(DomainError::code)?;
    store.library.set_pdf_view(&book.id, view).map_err(code)
}

fn code(error: StoreError) -> &'static str {
    error.code()
}
