//! Measures a 1,000-page PDF. Not part of the normal run:
//! cargo test --release -p readyomu-formats --test pdf_large -- --ignored --nocapture

mod sample_pdf;

use std::time::Instant;

use readyomu_domain::FormatReader;
use readyomu_formats::PdfReader;
use sample_pdf::{Page, Pdf};

const LINE: &str = "Uma noite destas, vindo da cidade para o Engenho Novo, encontrei";

#[test]
#[ignore = "measurement, run by hand in release"]
fn thousand_pages() {
    let pages = (0..1_000).map(|_| Page::Text(vec![LINE; 45])).collect();
    let bytes = Pdf::pages(pages).bytes();
    let reader = PdfReader::new(sample_pdf::pdfium_dir());

    let started = Instant::now();
    let book = reader.read(&bytes).expect("large PDF is read");
    let elapsed = started.elapsed();

    let chars: usize = book.segments.iter().map(|s| s.text.chars().count()).sum();
    println!(
        "pdf {} KiB, {} pages, {chars} chars, cover {} KiB: {elapsed:?}",
        bytes.len() / 1024,
        book.segments.len(),
        book.cover.map_or(0, |cover| cover.bytes.len() / 1024),
    );
    assert_eq!(book.page_count, Some(1_000));
}
