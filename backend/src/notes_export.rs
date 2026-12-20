//! The highlights and notes of a book, as a Markdown file.

use readyomu_domain::UiLanguage;

use crate::store::Store;

/// The file to save.
#[derive(Debug)]
pub struct NotesExport {
    /// A suggestion for the save dialog.
    pub file_name: String,
    pub markdown: String,
}

pub fn export(
    _store: &Store,
    _book_id: &str,
    _language: UiLanguage,
) -> Result<NotesExport, &'static str> {
    Ok(NotesExport {
        file_name: String::new(),
        markdown: String::new(),
    })
}
