//! The highlights and notes of many books, one Markdown file each, in a folder.

use std::path::Path;

use readyomu_domain::UiLanguage;
use serde::Serialize;

use crate::store::Store;

/// What happened to the chosen books. No path: only names of files and titles.
#[derive(Debug, Default, Serialize)]
pub struct FolderExport {
    /// Files that are now up to date.
    pub written: usize,
    /// Books without highlights or notes, so without a file.
    pub empty: usize,
    /// Files whose text the user changed: left as they were.
    pub edited: Vec<String>,
    /// Titles of the books whose file could not be written.
    pub failed: Vec<String>,
}

/// Not written yet: the tests come first.
pub fn export_folder(
    _store: &Store,
    _folder: &Path,
    _book_ids: &[String],
    _language: UiLanguage,
) -> Result<FolderExport, &'static str> {
    Ok(FolderExport::default())
}
