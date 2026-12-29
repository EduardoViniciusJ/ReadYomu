//! The pages a publisher printed in each EPUB. They are read from the file in the library
//! the first time they are needed and kept until the app closes, so no database holds them.

use std::{
    collections::HashMap,
    fs::File,
    io::BufReader,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, PoisonError},
};

use readyomu_domain::{BookFormat, PageMark};
use readyomu_formats::{EpubFiles, Imprint};

use super::Book;
use crate::import::{library_dir, original_path};

#[derive(Debug)]
pub struct PublisherPages {
    library: PathBuf,
    books: Mutex<HashMap<String, Arc<Vec<PageMark>>>>,
}

impl PublisherPages {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            library: library_dir(data_dir),
            books: Mutex::default(),
        }
    }

    /// The pages of the book, in the order of its list. Empty if it has none: a TXT, a PDF,
    /// an EPUB without a list, or a file that cannot be read. A missing file is not kept,
    /// so the next call tries again.
    pub fn of(&self, book: &Book) -> Arc<Vec<PageMark>> {
        if book.format != BookFormat::Epub {
            return Arc::default();
        }
        if let Some(kept) = self.lock().get(&book.id) {
            return Arc::clone(kept);
        }
        let path = original_path(&self.library, &book.id, book.format);
        let Ok(file) = File::open(path) else {
            return Arc::default();
        };
        let marks = EpubFiles::open(BufReader::new(file))
            .and_then(|mut files| files.page_marks())
            .unwrap_or_default();
        let marks = Arc::new(marks);
        self.lock().insert(book.id.clone(), Arc::clone(&marks));
        marks
    }

    /// Publisher and year of an EPUB, read from the file each time; empty when unknown.
    pub fn imprint(&self, book: &Book) -> Imprint {
        if book.format != BookFormat::Epub {
            return Imprint::default();
        }
        let path = original_path(&self.library, &book.id, book.format);
        let Ok(file) = File::open(path) else {
            return Imprint::default();
        };
        EpubFiles::open(BufReader::new(file))
            .and_then(|mut files| files.imprint())
            .unwrap_or_default()
    }

    /// Where the elements named by `(segment, id)` start; all unknown when the file cannot
    /// be read.
    pub fn anchors(&self, book: &Book, wanted: &[(u32, &str)]) -> Vec<Option<u32>> {
        let unknown = || vec![None; wanted.len()];
        if book.format != BookFormat::Epub || wanted.is_empty() {
            return unknown();
        }
        let path = original_path(&self.library, &book.id, book.format);
        let Ok(file) = File::open(path) else {
            return unknown();
        };
        EpubFiles::open(BufReader::new(file))
            .and_then(|mut files| files.anchors(wanted))
            .unwrap_or_else(|_| unknown())
    }

    pub fn forget(&self, book_id: &str) {
        self.lock().remove(book_id);
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Arc<Vec<PageMark>>>> {
        self.books.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
