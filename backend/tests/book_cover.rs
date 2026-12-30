//! The cover of a book, through the command the window calls.

mod common;

use std::{fs, path::PathBuf};

use common::{TestApp, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Added, Database, NewBook, new_id};
use serde_json::{Value, json};
use tauri::Manager;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nthe first page";
const JPEG: &[u8] = b"\xFF\xD8\xFF\xE0the cover of the file";

struct Shelf {
    app: TestApp,
    library: PathBuf,
}

impl Shelf {
    fn new(test: &str) -> Self {
        let dir = data_dir(&format!("book-cover-{test}"));
        Self {
            app: TestApp::start(&dir),
            library: dir.join("library"),
        }
    }

    /// A book as the import leaves it, with a file named `cover.<ending>`.
    fn add(&self, has_cover: bool, file: Option<(&str, &[u8])>) -> String {
        let id = new_id();
        let book = NewBook {
            id: id.clone(),
            file_hash: format!("hash of {id}"),
            format: BookFormat::Epub,
            title: "Livro".into(),
            author: None,
            language: None,
            page_count: None,
            has_cover,
            needs_ocr: false,
        };
        let database = self.app.0.state::<Database>();
        let library = &database.store().unwrap().library;
        assert_eq!(library.add_book(&book).unwrap(), Added::New);
        if let Some((ending, bytes)) = file {
            let folder = self.library.join(&id);
            fs::create_dir_all(&folder).unwrap();
            fs::write(folder.join(format!("cover.{ending}")), bytes).unwrap();
        }
        id
    }

    fn cover(&self, id: &str) -> Result<Vec<u8>, Value> {
        self.app
            .invoke_bytes("read_book_cover", json!({ "bookId": id }))
    }
}

fn code(code: &str) -> Result<Vec<u8>, Value> {
    Err(json!({ "code": code }))
}

#[test]
fn gives_the_picture_kept_by_the_import() {
    let shelf = Shelf::new("kept");
    let page = shelf.add(true, Some(("png", PNG)));
    let photo = shelf.add(true, Some(("jpg", JPEG)));
    assert_eq!(shelf.cover(&page).unwrap(), PNG);
    assert_eq!(shelf.cover(&photo).unwrap(), JPEG);
}

#[test]
fn says_which_books_have_one() {
    let shelf = Shelf::new("list");
    let with = shelf.add(true, Some(("png", PNG)));
    shelf.add(false, None);
    let books = shelf.app.invoke("list_books", json!({})).unwrap();
    for book in books.as_array().unwrap() {
        assert_eq!(book["hasCover"], json!(book["id"] == json!(with)));
    }
}

/// The interface draws one in all of these.
#[test]
fn refuses_a_book_without_a_cover_that_can_be_shown() {
    let shelf = Shelf::new("none");
    let missing = code("book_cover_missing");
    assert_eq!(shelf.cover(&shelf.add(false, None)), missing);
    assert_eq!(shelf.cover(&shelf.add(true, None)), missing);
    // The bytes say what it is, not the name.
    let page = shelf.add(true, Some(("png", b"<svg onload='alert(1)'/>")));
    assert_eq!(shelf.cover(&page), missing);
}

#[test]
fn an_id_never_becomes_another_path() {
    let shelf = Shelf::new("path");
    assert_eq!(shelf.cover("../library"), code("invalid_book_id"));
    assert_eq!(shelf.cover(&new_id()), code("not_found"));
}
