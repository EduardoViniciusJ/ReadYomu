//! Importing book files: read, check, copy into the library and save the text.
//! Runs in the worker thread of `queue`; nothing here touches the window.

mod queue;

use std::path::{Path, PathBuf};

use readyomu_domain::{FormatError, FormatReader};

use crate::store::{Store, StoreError};

pub use queue::{Importer, PROGRESS_EVENT, Progress, Status};

/// Most files one call may queue.
pub const MAX_FILES_PER_CALL: usize = 1_000;

/// What happened to an imported file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Imported {
    New(String),
    /// The same file was already in the library: nothing was added.
    AlreadyThere(String),
    /// It had been removed and came back with its annotations.
    Restored(String),
}

impl Imported {
    pub fn book_id(&self) -> &str {
        match self {
            Self::New(id) | Self::AlreadyThere(id) | Self::Restored(id) => id,
        }
    }
}

#[derive(Debug)]
pub enum ImportError {
    UnsupportedFormat,
    FileUnreadable,
    Format(FormatError),
    Store(StoreError),
}

impl ImportError {
    /// Stable code the interface translates. The details stay in Rust.
    pub fn code(&self) -> &'static str {
        match self {
            Self::UnsupportedFormat => "unsupported_format",
            Self::FileUnreadable => "file_unreadable",
            Self::Format(error) => error.code(),
            Self::Store(error) => error.code(),
        }
    }
}

/// Folder with one subfolder per book: `library/<book-id>/original.<ext>`.
pub fn library_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("library")
}

/// Imports one file. The user's file is only read, never changed.
pub fn import_file(
    store: &Store,
    library: &Path,
    readers: &[Box<dyn FormatReader>],
    path: &Path,
) -> Result<Imported, ImportError> {
    let _ = (store, library, readers, path);
    Err(ImportError::UnsupportedFormat) // TDD: not implemented yet
}

/// Removes what an import cut short (app closed in the middle) left behind.
pub fn clean_leftovers(library: &Path) {
    let _ = library; // TDD: not implemented yet
}

/// Checks the paths sent by the interface: absolute, of a known extension.
pub fn validate_paths(paths: &[String]) -> Result<Vec<PathBuf>, &'static str> {
    let _ = paths;
    Ok(Vec::new()) // TDD: not implemented yet
}
