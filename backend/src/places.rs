//! Where a highlight or a note is, in words: its chapter and its page.

use std::sync::Arc;

use readyomu_domain::{BookFormat, Location, PageMark, page_at, stats::CHARS_PER_PAGE};

use crate::store::{Book, Store, StoreError, TocEntry};

/// What the app knows of a book to name the places in it.
pub struct Places {
    format: BookFormat,
    /// Only the entries with a title, in order.
    toc: Vec<TocEntry>,
    /// Characters of each segment; empty in a PDF, whose pages are the segments.
    lengths: Vec<u64>,
    /// The pages the publisher printed; empty if the book has none.
    marks: Arc<Vec<PageMark>>,
}

#[derive(Default)]
pub struct Place {
    pub chapter: Option<String>,
    /// Exact in a PDF; estimated by the size of the text in an EPUB or a TXT.
    pub page: Option<u32>,
    /// The page the publisher printed, as it is printed ("49", "xiv"). When there is one,
    /// `page` is only the estimate.
    pub publisher_page: Option<String>,
}

impl Places {
    pub fn of(store: &Store, book: &Book) -> Result<Self, StoreError> {
        let mut toc = store.content.toc(&book.id)?;
        toc.retain(|entry| !entry.title.trim().is_empty());
        let lengths = match book.format {
            BookFormat::Pdf => Vec::new(),
            _ => store.content.lengths(&book.id)?,
        };
        Ok(Self {
            format: book.format,
            toc,
            lengths,
            marks: store.pages.of(book),
        })
    }

    pub fn at(&self, at: Location) -> Place {
        Place {
            chapter: self.chapter(at.segment),
            page: self.page(at),
            publisher_page: page_at(&self.marks, at).map(str::to_owned),
        }
    }

    /// The first entry of the nearest segment that starts there or before. Entries
    /// inside a segment cannot be told apart by the offset.
    fn chapter(&self, segment: u32) -> Option<String> {
        let starts = self.toc.iter().map(|entry| entry.segment);
        let nearest = starts.filter(|start| *start <= segment).max()?;
        let entry = self.toc.iter().find(|entry| entry.segment == nearest)?;
        Some(entry.title.trim().to_owned())
    }

    /// The same rule as the reader and the reading statistics.
    fn page(&self, at: Location) -> Option<u32> {
        if self.format == BookFormat::Pdf {
            return Some(at.segment.saturating_add(1));
        }
        let per_page = CHARS_PER_PAGE as u64;
        let total: u64 = self.lengths.iter().sum();
        let before: u64 = self.lengths.iter().take(at.segment as usize).sum();
        let last = total.div_ceil(per_page);
        let page = ((before + u64::from(at.offset)) / per_page + 1).min(last);
        u32::try_from(page).ok().filter(|page| *page > 0)
    }
}
