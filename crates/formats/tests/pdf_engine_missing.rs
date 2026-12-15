//! Without the PDFium library the reader fails with a code, never a panic.
//! Its own test binary: PDFium binds once per process, so no other test here
//! may load the real library first.

mod sample_pdf;

use std::{fs, path::Path};

use readyomu_domain::{FormatError, FormatReader};
use readyomu_formats::PdfReader;
use sample_pdf::Pdf;

fn assert_engine_missing(library_dir: &Path) {
    let reader = PdfReader::new(library_dir.into());
    assert_eq!(
        reader.read(&Pdf::with_text().bytes()),
        Err(FormatError::EngineMissing)
    );
}

#[test]
fn missing_pdfium_library_is_an_error_code() {
    assert_engine_missing(Path::new(env!("CARGO_TARGET_TMPDIR")));
    assert_eq!(FormatError::EngineMissing.code(), "pdf_engine_missing");
}

#[test]
fn damaged_pdfium_library_is_an_error_code() {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("damaged-pdfium");
    fs::create_dir_all(&dir).unwrap();
    for name in ["pdfium.dll", "libpdfium.so", "libpdfium.dylib"] {
        fs::write(dir.join(name), "not a library ".repeat(100)).unwrap();
    }
    assert_engine_missing(&dir);
}

/// `target/pdfium` exists, but a relative folder is never searched.
#[test]
fn relative_library_folder_is_refused() {
    sample_pdf::pdfium_dir();
    assert_engine_missing(Path::new("../../target/pdfium"));
    assert_engine_missing(Path::new(""));
}
