//! Drawing the pages of a PDF for the OCR, with real PDFium.

mod sample_pdf;

use std::io::Cursor;

use readyomu_domain::{FormatError, GrayImage, ScanPages, Scans};
use readyomu_formats::PdfScans;
use sample_pdf::{Page, Pdf, pdfium_dir};

/// More does not read better: measured in `ocr-plano.md`.
const LONG_SIDE: u32 = 2_200;

fn with_pages<T>(pdf: &Pdf, use_pages: impl FnOnce(&mut dyn ScanPages) -> T) -> T {
    let scans = PdfScans::new(pdfium_dir());
    let mut pages = scans.open(Box::new(Cursor::new(pdf.bytes()))).unwrap();
    use_pages(&mut *pages)
}

fn has_ink(image: &GrayImage) -> bool {
    image.pixels.iter().any(|&pixel| pixel < 128)
}

#[test]
fn a_page_is_drawn_upright_in_gray_with_its_proportions() {
    let pdf = Pdf::pages(vec![Page::Scanned, Page::Blank]);
    with_pages(&pdf, |pages| {
        let image = pages.page(0).unwrap();
        // 612 x 792 points.
        assert_eq!((image.width, image.height), (1_700, LONG_SIDE));
        assert_eq!(image.pixels.len(), 1_700 * 2_200);
        assert!(has_ink(&image));
        assert!(!has_ink(&pages.page(1).unwrap()), "paper is white");
    });
}

#[test]
fn a_page_that_is_not_there_is_an_error_and_the_others_go_on() {
    let pdf = Pdf::pages(vec![Page::Scanned]);
    with_pages(&pdf, |pages| {
        assert_eq!(pages.page(1), Err(FormatError::InvalidBook));
        assert_eq!(pages.page(u32::MAX), Err(FormatError::InvalidBook));
        assert!(pages.page(0).is_ok());
    });
}

#[test]
fn a_file_that_is_no_pdf_or_wants_a_password_is_refused() {
    let scans = PdfScans::new(pdfium_dir());
    let refused = |bytes: Vec<u8>| scans.open(Box::new(Cursor::new(bytes))).err();
    assert_eq!(
        refused(b"not a pdf".to_vec()),
        Some(FormatError::InvalidBook)
    );
    let locked = Pdf {
        password: true,
        ..Pdf::with_text()
    };
    assert_eq!(
        refused(locked.bytes()),
        Some(FormatError::PasswordProtected)
    );
}

/// The file says any size it wants: the picture always has a limit on both sides.
#[test]
fn a_page_of_absurd_size_has_a_picture_of_a_sane_one() {
    let sizes = [
        ("3", "14400"),
        ("14400", "3"),
        ("0.01", "20000"),
        ("1000000", "1000000"),
        ("99999999999", "1"),
        ("1", "1"),
        ("0", "0"),
        ("-500", "300"),
    ];
    for size in sizes {
        let pdf = Pdf {
            size: Some(size),
            ..Pdf::pages(vec![Page::Scanned, Page::Scanned])
        };
        with_pages(&pdf, |pages| match pages.page(0) {
            Ok(GrayImage {
                width,
                height,
                pixels,
            }) => {
                assert!((1..=LONG_SIDE).contains(&width), "{size:?}: {width}");
                assert!((1..=LONG_SIDE).contains(&height), "{size:?}: {height}");
                assert_eq!(pixels.len(), (width * height) as usize, "{size:?}");
            }
            // A page nobody can draw is also a good answer.
            Err(error) => assert_eq!(error, FormatError::InvalidBook, "{size:?}"),
        });
    }
}
