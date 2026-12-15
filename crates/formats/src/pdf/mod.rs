//! PDF through PDFium, a native library loaded at runtime from the folder the
//! app gives. One segment per page; a page that is only a picture needs OCR.

mod cover;
mod pages;
mod toc;

use std::{
    path::PathBuf,
    time::{Duration, Instant},
};

use pdfium_render::prelude::{
    PdfDocument, PdfDocumentMetadataTagType, Pdfium, PdfiumError, PdfiumInternalError,
};
use readyomu_domain::{BookFormat, BookMetadata, ExtractedBook, FormatError, FormatReader};

/// What a PDF may cost before it is refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PdfLimits {
    pub max_file_size: u64,
    pub max_pages: u32,
    /// Checked between pages: one PDFium call cannot be stopped halfway.
    pub time_budget: Duration,
}

impl Default for PdfLimits {
    fn default() -> Self {
        Self {
            max_file_size: 512 * 1024 * 1024,
            max_pages: 5_000,
            time_budget: Duration::from_secs(120),
        }
    }
}

pub struct PdfReader {
    library_dir: PathBuf,
    limits: PdfLimits,
}

impl PdfReader {
    /// `library_dir` holds `pdfium.dll`, `libpdfium.so` or `libpdfium.dylib`.
    pub fn new(library_dir: PathBuf) -> Self {
        Self::with_limits(library_dir, PdfLimits::default())
    }

    pub fn with_limits(library_dir: PathBuf, limits: PdfLimits) -> Self {
        Self {
            library_dir,
            limits,
        }
    }

    /// PDFium binds once per process; later calls reuse that library.
    /// Only an absolute folder: a relative one would let the system look for
    /// the library in other places.
    fn pdfium(&self) -> Result<Pdfium, FormatError> {
        if !self.library_dir.is_absolute() {
            return Err(FormatError::EngineMissing);
        }
        let path = Pdfium::pdfium_platform_library_name_at_path(&self.library_dir);
        match Pdfium::bind_to_library(path) {
            Ok(bindings) => Ok(Pdfium::new(bindings)),
            // Reuses the bound library: never loads another one.
            Err(PdfiumError::PdfiumLibraryBindingsAlreadyInitialized) => Ok(Pdfium::default()),
            Err(_) => Err(FormatError::EngineMissing),
        }
    }

    fn extract(
        &self,
        document: &PdfDocument,
        started: Instant,
    ) -> Result<ExtractedBook, FormatError> {
        let page_count =
            u32::try_from(document.pages().len()).map_err(|_| FormatError::InvalidBook)?;
        if page_count > self.limits.max_pages {
            return Err(FormatError::TooManyPages);
        }
        let deadline = started + self.limits.time_budget;
        let segments = pages::segments(document, deadline)?;
        let toc = toc::read(document, page_count);
        check(deadline)?;
        let cover = cover::first_page(document);
        check(deadline)?;
        Ok(ExtractedBook {
            metadata: metadata(document),
            cover,
            toc,
            segments,
            page_count: Some(page_count),
        })
    }
}

impl FormatReader for PdfReader {
    fn format(&self) -> BookFormat {
        BookFormat::Pdf
    }

    fn extractor_version(&self) -> u32 {
        1
    }

    fn max_file_size(&self) -> u64 {
        self.limits.max_file_size
    }

    /// By name, like the EPUB: a `.pdf` that is not a PDF is then `invalid_book`.
    fn detect(&self, file_name: &str, _head: &[u8]) -> bool {
        crate::has_extension(file_name, "pdf")
    }

    /// PDFium reads from the bytes in memory and never writes to them.
    fn read(&self, bytes: &[u8]) -> Result<ExtractedBook, FormatError> {
        let started = Instant::now();
        if bytes.len() as u64 > self.limits.max_file_size {
            return Err(FormatError::FileTooLarge);
        }
        let pdfium = self.pdfium()?;
        let document = pdfium
            .load_pdf_from_byte_slice(bytes, None)
            .map_err(load_error)?;
        self.extract(&document, started)
    }
}

/// The budget covers the whole read; a single PDFium call is not cut halfway.
fn check(deadline: Instant) -> Result<(), FormatError> {
    if Instant::now() >= deadline {
        Err(FormatError::TimedOut)
    } else {
        Ok(())
    }
}

fn load_error(error: PdfiumError) -> FormatError {
    match error {
        PdfiumError::PdfiumLibraryInternalError(PdfiumInternalError::PasswordError) => {
            FormatError::PasswordProtected
        }
        _ => FormatError::InvalidBook,
    }
}

fn metadata(document: &PdfDocument) -> BookMetadata {
    let tag = |kind| {
        let value = document.metadata().get(kind)?;
        let value = value.value().trim();
        (!value.is_empty()).then(|| clip(value, MAX_METADATA_CHARS))
    };
    BookMetadata {
        title: tag(PdfDocumentMetadataTagType::Title),
        author: tag(PdfDocumentMetadataTagType::Author),
        language: None,
    }
}

/// A title or author from a hostile file can be megabytes long.
const MAX_METADATA_CHARS: usize = 1_000;

fn clip(text: &str, max_chars: usize) -> String {
    text.chars().take(max_chars).collect()
}
