//! Importing book files: read, check, copy into the library and save the text.
//! Runs in the worker thread of `queue`; nothing here touches the window.

mod files;
mod paths;
mod queue;

use std::{fmt::Write as _, fs::File, io::Read, path::Path};

use readyomu_domain::{ExtractedBook, FormatError, FormatReader, pick_reader};
use sha2::{Digest, Sha256};

use crate::store::{Added, NewBook, Segment, Store, StoreError, TocEntry, new_id};

pub(crate) use files::set_aside;
pub use files::{clean_leftovers, cover_paths, library_dir, original_path};
pub use paths::{MAX_FILES_PER_CALL, validate_paths};
pub use queue::{Importer, PROGRESS_EVENT, Progress, Status, pdfium_dir};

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

impl From<FormatError> for ImportError {
    fn from(error: FormatError) -> Self {
        Self::Format(error)
    }
}

impl From<StoreError> for ImportError {
    fn from(error: StoreError) -> Self {
        Self::Store(error)
    }
}

impl From<std::io::Error> for ImportError {
    fn from(error: std::io::Error) -> Self {
        Self::Store(error.into())
    }
}

/// Imports one file. The user's file is only read, never changed.
pub fn import_file(
    store: &Store,
    library: &Path,
    readers: &[Box<dyn FormatReader>],
    path: &Path,
) -> Result<Imported, ImportError> {
    let (reader, bytes) = read_file(readers, path)?;
    let extracted = reader.read(&bytes)?;
    let book = new_book(reader, path, &bytes, &extracted);
    let staged = files::stage(library, &book, &bytes, extracted.cover.as_ref())?;
    let added = match store.library.add_book(&book) {
        Ok(added) => added,
        Err(error) => {
            staged.discard();
            return Err(error.into());
        }
    };
    let content = |id: &str| save_content(store, id, reader.extractor_version(), &extracted);
    let result = match &added {
        Added::New => Imported::New(book.id.clone()),
        Added::Restored(id) => Imported::Restored(id.clone()),
        Added::AlreadyThere(id) => Imported::AlreadyThere(id.clone()),
    };
    let finished = match &added {
        Added::AlreadyThere(id) => keep_existing(store, library, id, staged, content),
        _ => staged
            .install(library, result.book_id())
            .and_then(|()| content(result.book_id())),
    };
    if let Err(error) = finished {
        if added == Added::New {
            let _ = store.remove_book(&book.id, crate::store::Annotations::Delete);
            files::remove_book_dir(library, &book.id);
        }
        return Err(error);
    }
    Ok(result)
}

/// The book was already there: only puts back the copy or the text if they were lost.
fn keep_existing(
    store: &Store,
    library: &Path,
    id: &str,
    staged: files::Staged,
    content: impl Fn(&str) -> Result<(), ImportError>,
) -> Result<(), ImportError> {
    if files::has_original(library, id) {
        staged.discard();
    } else {
        staged.install(library, id)?;
    }
    if store.content.extractor_version(id)?.is_none() {
        content(id)?;
    }
    Ok(())
}

/// Picks the reader by name and first bytes, then reads the file within its limit.
fn read_file<'a>(
    readers: &'a [Box<dyn FormatReader>],
    path: &Path,
) -> Result<(&'a dyn FormatReader, Vec<u8>), ImportError> {
    let mut file = File::open(path).map_err(|_| ImportError::FileUnreadable)?;
    let size = file.metadata().map_err(|_| ImportError::FileUnreadable)?;
    if !size.is_file() {
        return Err(ImportError::FileUnreadable);
    }
    let mut head = Vec::new();
    let read_head = (&mut file).take(64).read_to_end(&mut head);
    read_head.map_err(|_| ImportError::FileUnreadable)?;
    let reader =
        pick_reader(readers, &file_name(path), &head).ok_or(ImportError::UnsupportedFormat)?;
    let limit = reader.max_file_size();
    if size.len() > limit {
        return Err(FormatError::FileTooLarge.into());
    }
    let mut bytes = head;
    let read_rest = file
        .take(limit + 1 - bytes.len() as u64)
        .read_to_end(&mut bytes);
    read_rest.map_err(|_| ImportError::FileUnreadable)?;
    if bytes.len() as u64 > limit {
        return Err(FormatError::FileTooLarge.into());
    }
    Ok((reader, bytes))
}

fn new_book(
    reader: &dyn FormatReader,
    path: &Path,
    bytes: &[u8],
    extracted: &ExtractedBook,
) -> NewBook {
    let metadata = &extracted.metadata;
    let stem = path
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned());
    NewBook {
        id: new_id(),
        file_hash: sha256(bytes),
        format: reader.format(),
        title: metadata.title.clone().or(stem).unwrap_or_default(),
        author: metadata.author.clone(),
        language: metadata.language.clone(),
        page_count: extracted.page_count,
        has_cover: extracted.cover.is_some(),
        needs_ocr: extracted.segments.iter().any(|segment| segment.needs_ocr),
    }
}

fn save_content(
    store: &Store,
    id: &str,
    extractor_version: u32,
    extracted: &ExtractedBook,
) -> Result<(), ImportError> {
    let segments: Vec<Segment> = extracted
        .segments
        .iter()
        .map(|segment| Segment {
            href: segment.href.clone(),
            text: segment.text.clone(),
            needs_ocr: segment.needs_ocr,
        })
        .collect();
    let toc: Vec<TocEntry> = extracted
        .toc
        .iter()
        .map(|item| TocEntry {
            depth: item.depth,
            title: item.title.clone(),
            segment: item.segment,
            fragment: item.fragment.clone(),
        })
        .collect();
    Ok(store.content.save(id, extractor_version, &segments, &toc)?)
}

pub(crate) fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Lowercase hex, as stored in `books.file_hash`.
fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .fold(String::with_capacity(64), |mut hex, byte| {
            let _ = write!(hex, "{byte:02x}");
            hex
        })
}
