//! Without the PDFium library the reader fails with a code, never a panic.
//! Its own test binary: PDFium binds once per process, so no other test here
//! may load the real library first.

mod sample_pdf;

use readyomu_domain::{FormatError, FormatReader};
use readyomu_formats::PdfReader;
use sample_pdf::Pdf;

#[test]
fn missing_pdfium_library_is_an_error_code() {
    let reader = PdfReader::new(env!("CARGO_TARGET_TMPDIR").into());
    assert_eq!(
        reader.read(&Pdf::with_text().bytes()),
        Err(FormatError::EngineMissing)
    );
    assert_eq!(FormatError::EngineMissing.code(), "pdf_engine_missing");
}
