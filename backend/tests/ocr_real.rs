//! The whole way with the real PDFium and the engine of Windows, nothing fake: a scanned
//! PDF is imported, read by itself and found. Its own test binary: PDFium binds once per
//! process.
#![cfg(windows)]

mod common;
#[path = "../../crates/formats/tests/sample_pdf/mod.rs"]
mod sample_pdf;

use std::{
    fs,
    io::Cursor,
    path::Path,
    thread::sleep,
    time::{Duration, Instant},
};

use common::{TestApp, data_dir};
use readyomu_domain::Scans;
use readyomu_formats::PdfScans;
use readyomu_lib::import::pdfium_dir;
use sample_pdf::{Page, Pdf};
use serde_json::{Value, json};

/// Pages of this text as pictures, without a letter of text in the file.
fn scan(lines: Vec<&'static str>, pages: usize) -> Vec<u8> {
    let test_exe = std::env::current_exe().unwrap();
    let resources: &Path = test_exe.ancestors().nth(2).expect("target/<profile>");
    let scans = PdfScans::new(pdfium_dir(resources));
    let typed = Pdf::pages(vec![Page::Text(lines)]).bytes();
    let image = scans
        .open(Box::new(Cursor::new(typed)))
        .unwrap()
        .page(0)
        .unwrap();
    Pdf {
        picture: Some((image.width, image.height, image.pixels)),
        ..Pdf::pages((0..pages).map(|_| Page::Scanned).collect())
    }
    .bytes()
}

fn wait<T>(what: &str, mut look: impl FnMut() -> Option<T>) -> T {
    let started = Instant::now();
    loop {
        if let Some(found) = look() {
            return found;
        }
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "waiting: {what}"
        );
        sleep(Duration::from_millis(50));
    }
}

#[test]
fn a_scanned_pdf_is_imported_read_and_found() {
    let data = data_dir("ocr-real");
    let lines = vec![
        "Another night, coming from town to the new house, I met on the train",
        "a young man from this neighborhood, whom I know by sight and hat.",
    ];
    let bytes = scan(lines, 2);
    let source = data.with_extension("scanned.pdf");
    fs::write(&source, &bytes).unwrap();
    let app = TestApp::start(&data);
    app.invoke("import_files", json!({ "paths": [source] }))
        .unwrap();
    let book = wait("the import", || {
        let books = app.invoke("list_books", json!({})).ok()?;
        books[0]["id"].as_str().map(str::to_owned)
    });
    let status = wait("the reading", || {
        let status = app
            .invoke("get_ocr_status", json!({ "bookId": book }))
            .ok()?;
        let over = ["finished", "failed", "language_missing"];
        let state = status["state"].as_str()?;
        over.contains(&state).then_some(status.clone())
    });
    // A Windows without English says so: any other answer is wrong.
    if status["state"] == "language_missing" {
        assert_eq!(status["language"], "en");
        return;
    }
    assert_eq!(
        (&status["state"], &status["done"]),
        (&json!("finished"), &json!(2))
    );

    let search = |command: &str, body: Value| app.invoke(command, body).unwrap();
    let found = search(
        "search_book",
        json!({ "bookId": book, "query": "young man" }),
    );
    let pages: Vec<&Value> = found["hits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|hit| &hit["locator"]["segment"])
        .collect();
    assert_eq!(pages, [0, 1]);
    let everywhere = search("search_library", json!({ "query": "new house" }));
    assert_eq!(everywhere["books"][0]["book"]["id"], book);
    let kept = data.join("library").join(&book).join("original.pdf");
    assert_eq!(fs::read(kept).unwrap(), bytes);
}
