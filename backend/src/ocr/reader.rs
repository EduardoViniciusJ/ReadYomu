//! Reads the scanned pages of one book. It knows no thread and no window.

use std::{
    fs::File,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

use readyomu_domain::{FormatError, OcrEngine, OcrError, OcrPage, ScanPages, Scans, read_page};
use serde::Serialize;

use crate::{
    import::original_path,
    library::find,
    store::{Book, OcrSource, Store, StoreError},
};

/// Every failure is the stable code the interface translates.
pub(super) type Result<T> = std::result::Result<T, &'static str>;

pub struct BookReader<'a> {
    pub store: &'a Store,
    pub library: &'a Path,
    pub engine: &'a dyn OcrEngine,
    pub scans: &'a dyn Scans,
}

/// Scanned pages of a book.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Count {
    pub done: u32,
    pub total: u32,
    /// Could not be read this time. They are not in `done`.
    pub failed: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ended {
    Finished,
    Stopped,
}

impl BookReader<'_> {
    /// The scanned pages this engine did not read in this language yet, in order.
    pub fn pending(&self, book_id: &str, language: &str) -> Result<Vec<u32>> {
        let mut pages = self.store.content.scanned(book_id).map_err(code)?;
        let sources = self.store.ocr.sources(book_id).map_err(code)?;
        let source = self.source(language);
        pages.retain(|page| sources.get(page) != Some(&source));
        Ok(pages)
    }

    /// Reads what is pending, and saves each page before the next. `stop` ends it between
    /// two pages. `progress` hears each page.
    pub fn read(
        &self,
        book_id: &str,
        language: &str,
        stop: &AtomicBool,
        progress: &mut dyn FnMut(Count),
    ) -> Result<Ended> {
        let book = find(self.store, book_id)?;
        let given = self.give_back_texts(book_id)?;
        let pending = self.pending(book_id, language)?;
        let ended = if pending.is_empty() {
            Ok(Ended::Finished)
        } else {
            self.read_pages(&book, language, &pending, stop, progress)
        };
        if given || !pending.is_empty() {
            self.forget_index(book_id)?;
        }
        ended
    }

    /// The index was made from the text before. Until it is made again, the search reads
    /// the book itself.
    fn forget_index(&self, book_id: &str) -> Result<()> {
        self.store.search.remove(book_id).map_err(code)
    }

    fn read_pages(
        &self,
        book: &Book,
        language: &str,
        pending: &[u32],
        stop: &AtomicBool,
        progress: &mut dyn FnMut(Count),
    ) -> Result<Ended> {
        let total = self.store.content.scanned(&book.id).map_err(code)?.len();
        let mut count = Count {
            done: (total - pending.len()) as u32,
            total: total as u32,
            failed: 0,
        };
        let source = self.source(language);
        let mut pages = self.open(book)?;
        for &page in pending {
            if stop.load(Ordering::SeqCst) {
                return Ok(Ended::Stopped);
            }
            self.check_there(&book.id)?;
            match self.page(&mut *pages, page, language)? {
                Some(read) => {
                    self.save(&book.id, page, &source, &read)?;
                    count.done += 1;
                }
                None => count.failed += 1,
            }
            progress(count);
        }
        Ok(Ended::Finished)
    }

    /// `None` for a page that could not be read; the others may still be.
    pub(super) fn page(
        &self,
        pages: &mut dyn ScanPages,
        page: u32,
        language: &str,
    ) -> Result<Option<OcrPage>> {
        let Ok(image) = pages.page(page) else {
            return Ok(None);
        };
        match read_page(self.engine, &image, language) {
            Ok(read) => Ok(Some(read)),
            Err(OcrError::Failed) => Ok(None),
            Err(error) => Err(error.code()),
        }
    }

    /// The text before the page: if the app closes in between, it is read again. The index
    /// before both, and at each page: another book may have made it again meanwhile.
    fn save(&self, book_id: &str, page: u32, source: &OcrSource, read: &OcrPage) -> Result<()> {
        self.forget_index(book_id)?;
        let content = &self.store.content;
        let saved = content.set_scanned_text(book_id, page, &read.text());
        saved.map_err(code)?;
        self.store
            .ocr
            .save(book_id, page, source, read)
            .map_err(code)?;
        self.check_there(book_id)
    }

    /// The user may remove the book at any moment: nothing of it stays behind.
    fn check_there(&self, book_id: &str) -> Result<()> {
        let version = self.store.content.extractor_version(book_id);
        if version.map_err(code)?.is_none() {
            self.store.ocr.delete(book_id).map_err(code)?;
            return Err(StoreError::NotFound.code());
        }
        Ok(())
    }

    /// The text of the pages already read, when the one of the book was made again from the
    /// file. Whether there was any to give.
    pub(super) fn give_back_texts(&self, book_id: &str) -> Result<bool> {
        let mut given = false;
        let sources = self.store.ocr.sources(book_id).map_err(code)?;
        for page in self.store.content.scanned(book_id).map_err(code)? {
            if !sources.contains_key(&page) {
                continue;
            }
            let segment = self.store.content.segment(book_id, page).map_err(code)?;
            if segment.is_none_or(|segment| !segment.text.is_empty()) {
                continue;
            }
            let read = self.store.ocr.page(book_id, page).map_err(code)?;
            let text = read.map(|read| read.text()).unwrap_or_default();
            if !text.is_empty() {
                if !given {
                    self.forget_index(book_id)?;
                }
                let content = &self.store.content;
                let saved = content.set_scanned_text(book_id, page, &text);
                saved.map_err(code)?;
                given = true;
            }
        }
        Ok(given)
    }

    fn source(&self, language: &str) -> OcrSource {
        OcrSource {
            engine: self.engine.name().to_owned(),
            language: language.to_owned(),
        }
    }

    pub(super) fn open(&self, book: &Book) -> Result<Box<dyn ScanPages + '_>> {
        let path = original_path(self.library, &book.id, book.format);
        let file = File::open(path).map_err(|_| "book_file_missing")?;
        self.scans.open(Box::new(file)).map_err(FormatError::code)
    }
}

pub(super) fn code(error: StoreError) -> &'static str {
    error.code()
}
