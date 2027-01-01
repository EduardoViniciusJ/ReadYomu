//! Finds out the language to read a book with.

use std::sync::atomic::{AtomicBool, Ordering};

use readyomu_domain::{OcrError, ScanPages, book_language, ocr_language};

use super::reader::{BookReader, Result, code};
use crate::{library::find, speech_language::samples, store::Book};

/// Pages read to find out the language of a book, for each language of the engine.
const SAMPLE_PAGES: usize = 3;

/// The language to read a book with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Chosen {
    /// One of the engine.
    Ready(String),
    /// The engine does not have the one of the book. `None`: nobody knows which it is.
    Missing(Option<String>),
    /// Told to stop before finding out.
    Stopped,
}

impl BookReader<'_> {
    /// The one the user said, the one the text of the book tells, the one a few pages tell
    /// or the one the file declares.
    pub fn language(&self, book_id: &str, stop: &AtomicBool) -> Result<Chosen> {
        let installed = self.engine.languages();
        if installed.is_empty() {
            return Err(OcrError::Unavailable.code());
        }
        let book = find(self.store, book_id)?;
        let scanned = self.store.content.scanned(book_id).map_err(code)?;
        if let Some(wanted) = self.told(&book, scanned.len())? {
            return Ok(chosen(wanted, &installed));
        }
        let mut pages = self.open(&book)?;
        let mut most: Option<(usize, &String)> = None;
        // Letters another language does not know give no text, so each one has a try.
        for language in &installed {
            let texts = self.sample(&mut *pages, &scanned, language, stop)?;
            if stop.load(Ordering::SeqCst) {
                return Ok(Chosen::Stopped);
            }
            let samples: Vec<&str> = texts.iter().map(String::as_str).collect();
            if let Some(wanted) = book_language(None, &samples) {
                return Ok(chosen(wanted, &installed));
            }
            let chars: usize = texts.iter().map(|text| text.chars().count()).sum();
            if chars > most.map_or(0, |(chars, _)| chars) {
                most = Some((chars, language));
            }
        }
        if let Some(declared) = book_language(book.language.as_deref(), &[]) {
            return Ok(chosen(declared, &installed));
        }
        // Too little text to tell, as in a book of pictures: the one that found most.
        let most = most.map(|(_, language)| Chosen::Ready(language.clone()));
        Ok(most.unwrap_or(Chosen::Missing(None)))
    }

    /// The one the user said or, when at least half of the pages have a text of their own,
    /// the one of that text: a lone page may be the notice of who scanned the book.
    fn told(&self, book: &Book, scanned: usize) -> Result<Option<String>> {
        let choice = self.store.library.book_language_choice(&book.id);
        if let Some(choice) = choice.map_err(code)? {
            return Ok(Some(choice));
        }
        let segments = self.store.content.segments(&book.id).map_err(code)?;
        let own = segments
            .iter()
            .filter(|segment| !segment.needs_ocr && !segment.text.trim().is_empty());
        let own: Vec<&str> = own.map(|segment| segment.text.as_str()).collect();
        if own.len() < scanned {
            return Ok(None);
        }
        Ok(book_language(book.language.as_deref(), &samples(&own)))
    }

    /// The text of a few pages from along the book.
    fn sample(
        &self,
        pages: &mut dyn ScanPages,
        scanned: &[u32],
        language: &str,
        stop: &AtomicBool,
    ) -> Result<Vec<String>> {
        let wanted = SAMPLE_PAGES.min(scanned.len());
        let mut texts = Vec::new();
        for n in 0..wanted {
            if stop.load(Ordering::SeqCst) {
                break;
            }
            // From the middle of each part: the first pages are covers and notices.
            let page = scanned[(2 * n + 1) * scanned.len() / (2 * wanted)];
            texts.extend(self.page(pages, page, language)?.map(|page| page.text()));
        }
        Ok(texts)
    }
}

fn chosen(wanted: String, installed: &[String]) -> Chosen {
    ocr_language(&wanted, installed).map_or(Chosen::Missing(Some(wanted)), Chosen::Ready)
}
