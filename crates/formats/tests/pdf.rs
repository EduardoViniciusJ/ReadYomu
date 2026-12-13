//! The PDF reader with real PDFium and small PDFs written by the tests.

mod sample_pdf;

use std::time::Duration;

use readyomu_domain::{BookMetadata, ExtractedBook, FormatError, FormatReader, ImageKind, TocItem};
use readyomu_formats::{PdfLimits, PdfReader};
use sample_pdf::{Page, Pdf, pdfium_dir};

fn reader() -> PdfReader {
    PdfReader::new(pdfium_dir())
}

fn read(pdf: &Pdf) -> Result<ExtractedBook, FormatError> {
    reader().read(&pdf.bytes())
}

fn toc_item(depth: u32, title: &str, segment: u32) -> TocItem {
    TocItem {
        depth,
        title: title.into(),
        segment,
        fragment: None,
    }
}

/// By name only, like the EPUB: a `.pdf` that is not a PDF is `invalid_book`.
#[test]
fn detects_pdf_by_name() {
    let reader = reader();
    assert!(reader.detect("Dom Casmurro.pdf", b"%PDF-1.7"));
    assert!(reader.detect("LIVRO.PDF", b"%PDF-1.7"));
    assert!(reader.detect("broken.pdf", b"not a pdf"));
    assert!(!reader.detect("book.epub", b"%PDF-1.7"));
    assert!(!reader.detect("pdf", b"%PDF-1.7"));
}

#[test]
fn pdf_with_text_gives_metadata_cover_toc_and_one_segment_per_page() {
    let book = read(&Pdf::with_text()).expect("PDF with text is read");

    assert_eq!(
        book.metadata,
        BookMetadata {
            title: Some("Dom Casmurro".into()),
            author: Some("Machado de Assis".into()),
            language: None,
        }
    );
    assert_eq!(book.page_count, Some(2));
    assert_eq!(book.segments.len(), 2);
    let first = &book.segments[0];
    assert!(first.text.contains("Capítulo I"), "{:?}", first.text);
    assert!(first.text.contains("Uma noite destas, vindo da cidade."));
    assert!(book.segments[1].text.contains("Do livro."));
    assert!(book.segments.iter().all(|segment| !segment.needs_ocr));
    assert!(book.segments.iter().all(|segment| segment.href.is_none()));
    assert_eq!(
        book.toc,
        [
            toc_item(0, "Capítulo I", 0),
            toc_item(1, "Seção", 0),
            toc_item(0, "Capítulo II", 1),
        ]
    );
}

#[test]
fn cover_is_the_first_page_rendered_as_png() {
    let book = read(&Pdf::with_text()).unwrap();
    let cover = book.cover.expect("first page rendered");
    assert_eq!(cover.kind, ImageKind::Png);
    assert_eq!(ImageKind::sniff(&cover.bytes), Some(ImageKind::Png));
}

/// T08: "cora-ção" at the end of a line must be found as "coração".
#[test]
fn words_split_by_a_hyphen_at_the_end_of_a_line_are_joined() {
    let pdf = Pdf::pages(vec![Page::Text(vec!["Bate o cora-", "ção bem-te-vi."])]);
    let text = &read(&pdf).unwrap().segments[0].text;
    assert!(text.contains("coração bem-te-vi."), "{text:?}");
}

#[test]
fn scanned_pages_need_ocr_and_blank_ones_do_not() {
    let pdf = Pdf::pages(vec![Page::Text(vec!["Texto."]), Page::Scanned, Page::Blank]);
    let book = read(&pdf).expect("scanned PDF is read");

    let needs_ocr: Vec<bool> = book.segments.iter().map(|s| s.needs_ocr).collect();
    assert_eq!(needs_ocr, [false, true, false]);
    assert_eq!(book.segments[1].text, "");
    assert_eq!(book.page_count, Some(3));
}

#[test]
fn pdf_without_outlines_has_an_empty_toc_and_no_title() {
    let book = read(&Pdf::pages(vec![Page::Text(vec!["Só texto."])])).unwrap();
    assert!(book.toc.is_empty());
    assert_eq!(book.metadata, BookMetadata::default());
    assert!(book.segments[0].text.contains("Só texto."));
}

#[test]
fn pdf_with_a_password_is_refused() {
    let pdf = Pdf {
        password: true,
        ..Pdf::with_text()
    };
    assert_eq!(read(&pdf), Err(FormatError::PasswordProtected));
}

#[test]
fn broken_files_are_invalid_books() {
    let valid = Pdf::with_text().bytes();
    let broken: [&[u8]; 4] = [
        b"",
        b"not a pdf at all",
        b"%PDF-1.7\n1 0 obj << /Type /Catalog >> garbage",
        &valid[..valid.len() / 3],
    ];
    for bytes in broken {
        assert_eq!(
            reader().read(bytes),
            Err(FormatError::InvalidBook),
            "{:?}",
            String::from_utf8_lossy(&bytes[..bytes.len().min(20)])
        );
    }
}

#[test]
fn reading_never_changes_the_bytes() {
    let bytes = Pdf::with_text().bytes();
    let copy = bytes.clone();
    reader().read(&bytes).unwrap();
    assert_eq!(bytes, copy);
}

#[test]
fn limits_of_size_pages_and_time() {
    let bytes = Pdf::with_text().bytes();
    let limited = |limits| PdfReader::with_limits(pdfium_dir(), limits);
    let defaults = PdfLimits::default();

    let size = limited(PdfLimits {
        max_file_size: bytes.len() as u64 - 1,
        ..defaults
    });
    assert_eq!(size.max_file_size(), bytes.len() as u64 - 1);
    assert_eq!(size.read(&bytes), Err(FormatError::FileTooLarge));

    let pages = limited(PdfLimits {
        max_pages: 1,
        ..defaults
    });
    assert_eq!(pages.read(&bytes), Err(FormatError::TooManyPages));

    let time = limited(PdfLimits {
        time_budget: Duration::ZERO,
        ..defaults
    });
    assert_eq!(time.read(&bytes), Err(FormatError::TimedOut));
}

#[test]
fn default_limits() {
    let limits = PdfLimits::default();
    assert_eq!(limits.max_file_size, 512 * 1024 * 1024);
    assert_eq!(limits.max_pages, 5_000);
    assert_eq!(limits.time_budget, Duration::from_secs(120));
    assert_eq!(reader().max_file_size(), limits.max_file_size);
}

/// A hostile page with endless text is cut, so it cannot fill the memory.
#[test]
fn text_of_one_page_is_capped() {
    let line: &'static str = "a".repeat(25_000).leak();
    let book = read(&Pdf::pages(vec![Page::Text(vec![line])])).unwrap();
    assert_eq!(book.segments[0].text.chars().count(), 20_000);
}
