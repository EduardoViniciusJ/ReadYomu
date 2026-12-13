//! PDF through PDFium, a native library loaded at runtime from the folder the
//! app gives. One segment per page; a page that is only a picture needs OCR.

use std::{path::PathBuf, time::Duration};

use readyomu_domain::{BookFormat, ExtractedBook, FormatError, FormatReader};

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
            max_file_size: 0,
            max_pages: 0,
            time_budget: Duration::ZERO,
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

    fn detect(&self, _file_name: &str, _head: &[u8]) -> bool {
        let _ = &self.library_dir;
        false
    }

    fn read(&self, _bytes: &[u8]) -> Result<ExtractedBook, FormatError> {
        Err(FormatError::InvalidBook)
    }
}
