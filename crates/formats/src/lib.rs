//! Book file readers. Each one implements `FormatReader` from the domain.

mod epub;
mod opening;
mod pdf;
mod txt;

use std::path::Path;

pub use epub::{EpubFiles, EpubReader, Imprint};
pub use opening::{MAX_OPENING_CHARS, OpeningParagraph, txt_opening};
pub use pdf::{PdfLimits, PdfReader, PdfScans};
pub use txt::{TxtReader, decode_text};

use readyomu_domain::FormatReader;

/// Every reader the app knows, in the order they are tried. `pdfium_dir` is
/// the folder of the PDFium library.
pub fn readers(pdfium_dir: &Path) -> Vec<Box<dyn FormatReader>> {
    vec![
        Box::new(EpubReader),
        Box::new(PdfReader::new(pdfium_dir.to_path_buf())),
        Box::new(TxtReader),
    ]
}

/// `name.EXT` in any case, with something before the dot.
fn has_extension(file_name: &str, extension: &str) -> bool {
    file_name
        .rsplit_once('.')
        .is_some_and(|(stem, found)| !stem.is_empty() && found.eq_ignore_ascii_case(extension))
}
