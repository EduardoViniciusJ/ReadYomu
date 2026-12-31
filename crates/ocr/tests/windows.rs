//! The engine of Windows with a page drawn by the real PDFium. Every Windows comes with
//! the language it was installed in; a Latin one is enough here.
#![cfg(windows)]

#[path = "../../formats/tests/sample_pdf/mod.rs"]
mod sample_pdf;

use std::{io::Cursor, thread};

use readyomu_domain::{GrayImage, OcrEngine, OcrError, Scans, read_page};
use readyomu_formats::PdfScans;
use readyomu_ocr::SystemOcr;
use sample_pdf::{Page, Pdf, pdfium_dir};

fn drawn(page: Page) -> GrayImage {
    let bytes = Pdf::pages(vec![page]).bytes();
    let scans = PdfScans::new(pdfium_dir());
    let mut pages = scans.open(Box::new(Cursor::new(bytes))).unwrap();
    pages.page(0).unwrap()
}

fn latin() -> String {
    let languages = SystemOcr.languages();
    let latin = ["en", "pt", "es", "fr", "de", "it"];
    let found = languages.iter().find(|tag| latin.contains(&&tag[..2]));
    found
        .unwrap_or_else(|| panic!("no Latin language: {languages:?}"))
        .clone()
}

#[test]
fn reads_a_drawn_page_and_says_where_the_words_are() {
    let image = drawn(Page::Text(vec!["Another night", "coming from town"]));
    let language = latin();
    // Any thread will do: the queue has one of its own.
    let read = thread::spawn(move || read_page(&SystemOcr, &image, &language));
    let page = read.join().unwrap().unwrap();
    assert_eq!(page.text(), "Another night\ncoming from town");
    let first = &page.lines[0][0];
    let (width, height) = (f64::from(page.width), f64::from(page.height));
    assert!(first.x > 0.0 && first.x + first.w < width, "{first:?}");
    assert!(
        first.y > 0.0 && first.y + first.h < height / 4.0,
        "{first:?}"
    );
    assert!(page.lines[1][0].y > first.y + first.h / 2.0);
}

#[test]
fn a_blank_page_has_no_text() {
    let page = read_page(&SystemOcr, &drawn(Page::Blank), &latin()).unwrap();
    assert_eq!(page.text(), "");
}

#[test]
fn a_language_that_is_not_there_is_refused() {
    let read = SystemOcr.read(&drawn(Page::Blank), "tlh");
    assert_eq!(read, Err(OcrError::LanguageMissing));
}

#[test]
fn a_picture_that_is_not_one_is_refused() {
    let broken = GrayImage {
        width: 100,
        height: 100,
        pixels: vec![0; 10],
    };
    assert_eq!(SystemOcr.read(&broken, &latin()), Err(OcrError::Failed));
}

/// A page can be as thin as a line: it has no text or fails, and nothing breaks.
#[test]
fn a_picture_thin_as_a_line_does_not_break_the_engine() {
    for (width, height) in [(1, 2_200), (2_200, 1), (1, 1), (39, 39)] {
        let image = GrayImage {
            width,
            height,
            pixels: vec![0; (width * height) as usize],
        };
        match read_page(&SystemOcr, &image, &latin()) {
            Ok(page) => assert_eq!(page.text(), "", "{width} x {height}"),
            Err(error) => assert_eq!(error, OcrError::Failed, "{width} x {height}"),
        }
    }
}
