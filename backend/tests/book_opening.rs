//! The first page shown as the cover of a book without one, through the command the
//! window calls.

mod common;

use std::{fs, path::PathBuf};

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Added, Database, NewBook, new_id};
use serde_json::{Value, json};
use tauri::Manager;

struct Shelf {
    app: TestApp,
    library: PathBuf,
}

impl Shelf {
    fn new(test: &str) -> Self {
        let dir = data_dir(&format!("book-opening-{test}"));
        Self {
            app: TestApp::start(&dir),
            library: dir.join("library"),
        }
    }

    /// A book already in the library, with its copy and nothing else.
    fn add(&self, format: BookFormat, original: Option<&[u8]>) -> String {
        let id = new_id();
        let book = NewBook {
            id: id.clone(),
            file_hash: format!("hash of {id}"),
            format,
            title: "Livro".into(),
            author: None,
            language: None,
            page_count: None,
            has_cover: false,
            needs_ocr: false,
        };
        let database = self.app.0.state::<Database>();
        let library = &database.store().unwrap().library;
        assert_eq!(library.add_book(&book).unwrap(), Added::New);
        if let Some(bytes) = original {
            let folder = self.library.join(&id);
            fs::create_dir_all(&folder).unwrap();
            fs::write(folder.join(format!("original.{}", format.tag())), bytes).unwrap();
        }
        id
    }

    fn opening(&self, id: &str) -> Result<Value, Value> {
        self.app
            .invoke("read_book_opening", json!({ "bookId": id }))
    }
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

#[test]
fn gives_the_start_of_a_txt() {
    let shelf = Shelf::new("txt");
    let id = shelf.add(BookFormat::Txt, Some("O farol\n\nEra uma vez.".as_bytes()));
    let expected = json!([
        { "heading": false, "text": "O farol" },
        { "heading": false, "text": "Era uma vez." },
    ]);
    assert_eq!(shelf.opening(&id), Ok(expected));
}

#[test]
fn a_huge_txt_gives_only_its_start() {
    let shelf = Shelf::new("huge");
    let id = shelf.add(BookFormat::Txt, Some("ação ".repeat(400_000).as_bytes()));
    let opening = shelf.opening(&id).unwrap();
    let text = opening[0]["text"].as_str().unwrap();
    assert!(text.starts_with("ação ação") && text.len() < 10_000);
    assert!(!text.contains('\u{FFFD}') && !text.contains('Ã'));
}

#[test]
fn refuses_what_has_no_first_page_in_text() {
    let shelf = Shelf::new("refused");
    let pdf = shelf.add(BookFormat::Pdf, Some(b"%PDF-1.7"));
    assert_eq!(shelf.opening(&pdf), code("wrong_format"));
    let broken = shelf.add(BookFormat::Epub, Some(b"not a zip"));
    assert_eq!(shelf.opening(&broken), code("invalid_book"));
    let lost = shelf.add(BookFormat::Txt, None);
    assert_eq!(shelf.opening(&lost), code("book_file_missing"));
}

#[test]
fn an_id_never_becomes_another_path() {
    let shelf = Shelf::new("path");
    assert_eq!(shelf.opening("../library"), code("invalid_book_id"));
    assert_eq!(shelf.opening(&new_id()), code("not_found"));
}

#[test]
fn another_window_cannot_ask() {
    let shelf = Shelf::new("window");
    let id = shelf.add(BookFormat::Txt, Some(b"segredo"));
    let other = shelf.app.open("other");
    let body = json!({ "bookId": id });
    assert_denied_by_acl(common::invoke_on(
        LOCAL_URL,
        &other,
        "read_book_opening",
        body,
    ));
}
