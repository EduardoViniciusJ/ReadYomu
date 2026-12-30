//! Pages, pictures and shapes on the canvas, through the commands the window calls.

mod common;

use std::{
    fs,
    path::{Path, PathBuf},
};

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, base64, data_dir, invoke_raw, invoke_text};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Added, Database, NewBook, Store, new_id};
use serde_json::{Value, json};
use tauri::Manager;

const CFI: &str = "epubcfi(/6/4!/4/2,/1:0,/1:9)";
const PAGES: u32 = 10;

struct Board {
    app: TestApp,
    dir: PathBuf,
    book: String,
}

fn new_book(title: &str, format: BookFormat) -> NewBook {
    NewBook {
        id: new_id(),
        file_hash: format!("hash of {title}"),
        format,
        title: title.into(),
        author: None,
        language: None,
        page_count: (format == BookFormat::Pdf).then_some(PAGES),
        has_cover: false,
        needs_ocr: false,
    }
}

fn store(app: &TestApp) -> &Store {
    app.0.state::<Database>().inner().store().unwrap()
}

fn add_book(app: &TestApp, title: &str, format: BookFormat) -> String {
    let book = new_book(title, format);
    assert_eq!(store(app).library.add_book(&book).unwrap(), Added::New);
    book.id
}

fn code<T>(code: &str) -> Result<T, Value> {
    Err(json!({ "code": code }))
}

/// `base` with the fields of `change` in place of its own.
fn with(base: &Value, change: Value) -> Value {
    let mut changed = base.clone();
    for (key, value) in change.as_object().unwrap() {
        changed[key] = value.clone();
    }
    changed
}

fn node(change: Value) -> Value {
    let base = json!({
        "id": new_id(), "kind": "text", "highlightId": null, "noteId": null, "groupId": null,
        "x": 10.5, "y": -20.0, "w": 240.0, "h": 120.0, "body": "", "color": null,
    });
    with(&base, change)
}

fn image_card(image: &Value) -> Value {
    node(json!({ "kind": "image", "imageId": image }))
}

fn shape(shape: &str, body: &str) -> Value {
    node(json!({ "kind": "shape", "shape": shape, "body": body }))
}

fn text_place() -> Value {
    json!({ "segment": 2, "offset": 40, "anchor": { "cfi": CFI } })
}

fn pdf_place(page: u32) -> Value {
    json!({ "segment": page, "offset": 0, "anchor": { "page": page, "y": 0.0 } })
}

/// The header of a picture and something after it, which nobody here decodes.
fn png(width: u32, height: u32) -> Vec<u8> {
    let mut bytes = b"\x89PNG\r\n\x1A\n\0\0\0\x0DIHDR".to_vec();
    bytes.extend(width.to_be_bytes());
    bytes.extend(height.to_be_bytes());
    bytes.extend(b"\x08\x06\0\0\0 the pixels");
    bytes
}

fn jpeg(width: u16, height: u16) -> Vec<u8> {
    let mut bytes = b"\xFF\xD8\xFF\xC0\0\x0B\x08".to_vec();
    bytes.extend(height.to_be_bytes());
    bytes.extend(width.to_be_bytes());
    bytes.extend(b"\x01\x01\x11\0 the pixels");
    bytes
}

/// Every file under a folder, by its path from there.
fn files_in(dir: &Path) -> Vec<String> {
    let mut found = Vec::new();
    let mut folders = vec![dir.to_owned()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            if entry.path().is_dir() {
                folders.push(entry.path());
                continue;
            }
            let path = entry.path();
            let name = path.strip_prefix(dir).unwrap().to_string_lossy();
            found.push(name.replace('\\', "/"));
        }
    }
    found.sort();
    found
}

impl Board {
    fn new(test: &str) -> Self {
        Self::of(test, BookFormat::Epub)
    }

    fn of(test: &str, format: BookFormat) -> Self {
        let dir = data_dir(&format!("canvas-images-{test}"));
        let app = TestApp::start(&dir);
        let book = add_book(&app, "Livro", format);
        Self { app, dir, book }
    }

    fn restart(self) -> Self {
        let Self { app, dir, book } = self;
        drop(app);
        let app = TestApp::start(&dir);
        Self { app, dir, book }
    }

    fn add_to(&self, book: &str, bytes: Vec<u8>) -> Result<Value, Value> {
        let headers = [("book-id", book)];
        let main = self.app.main();
        let answer = invoke_raw(LOCAL_URL, &main, "add_canvas_image", &headers, bytes)?;
        Ok(answer.deserialize().unwrap())
    }

    /// The id of a new picture of the book.
    fn add(&self, bytes: Vec<u8>) -> Value {
        self.add_to(&self.book, bytes).unwrap()["id"].clone()
    }

    fn read_of(&self, book: &str, image: &Value) -> Result<Vec<u8>, Value> {
        let body = json!({ "bookId": book, "imageId": image });
        self.app.invoke_bytes("read_canvas_image", body)
    }

    fn read(&self, image: &Value) -> Result<Vec<u8>, Value> {
        self.read_of(&self.book, image)
    }

    fn save_to(&self, book: &str, changes: Value) -> Result<Value, Value> {
        let none = json!({ "nodes": [], "edges": [], "removedNodes": [], "removedEdges": [] });
        let body = json!({ "bookId": book, "changes": with(&none, changes) });
        self.app.invoke("save_canvas", body)
    }

    fn save(&self, changes: Value) -> Result<Value, Value> {
        self.save_to(&self.book, changes)
    }

    fn nodes(&self) -> Value {
        let body = json!({ "bookId": self.book });
        self.app.invoke("get_canvas", body).unwrap()["nodes"].clone()
    }

    fn remove_book(&self, keep_notes: bool) {
        let body = json!({ "bookId": self.book, "keepNotes": keep_notes });
        self.app.invoke("remove_book", body).unwrap();
    }

    fn images_dir(&self) -> PathBuf {
        self.dir.join("canvas-images")
    }

    fn files(&self) -> Vec<String> {
        files_in(&self.images_dir())
    }

    /// Where the file of a picture of the book must be.
    fn file(&self, image: &Value, extension: &str) -> String {
        format!("{}/{}.{extension}", self.book, image.as_str().unwrap())
    }
}

// --- The pictures ---

#[test]
fn only_the_local_main_window_may_call_the_commands() {
    let board = Board::new("acl");
    let (other, main) = (board.app.open("other"), board.app.main());
    let image = json!(new_id());
    for (url, window) in [(LOCAL_URL, &other), ("https://example.com", &main)] {
        for (cmd, body) in [
            ("choose_canvas_image", json!({ "bookId": board.book })),
            (
                "read_canvas_image",
                json!({ "bookId": board.book, "imageId": image }),
            ),
        ] {
            assert_denied_by_acl(board.app.invoke_from(url, window, cmd, body));
        }
        for cmd in ["add_canvas_image", "export_canvas"] {
            let headers = [("book-id", board.book.as_str())];
            let result = invoke_raw(url, window, cmd, &headers, png(4, 3));
            assert_denied_by_acl(result.map(|_| Value::Null));
        }
    }
    assert_eq!(board.files(), [""; 0]);
}

#[test]
fn a_picture_comes_back_the_same_after_restarting() {
    let board = Board::new("restart");
    let (drawing, photo) = (png(640, 480), jpeg(800, 600));
    let added = board.add_to(&board.book, drawing.clone()).unwrap();
    assert_eq!(
        (&added["width"], &added["height"]),
        (&json!(640), &json!(480))
    );
    let (first, second) = (added["id"].clone(), board.add(photo.clone()));
    assert_ne!(first, second);
    assert_eq!(board.read(&first).unwrap(), drawing);
    let cards = json!([image_card(&first), image_card(&second)]);
    board.save(json!({ "nodes": cards })).unwrap();

    // Only the two files, with names made here.
    let mut expected = [board.file(&first, "png"), board.file(&second, "jpg")];
    expected.sort();
    assert_eq!(board.files(), expected);

    let board = board.restart();
    assert_eq!(board.read(&first).unwrap(), drawing);
    assert_eq!(board.read(&second).unwrap(), photo);
    assert_eq!(board.files(), expected);
}

#[test]
fn only_a_book_of_the_library_takes_pictures() {
    let board = Board::new("books");
    let all = |book: &str, expected: &str| {
        let added = board.add_to(book, png(4, 3));
        assert_eq!(added, code(expected), "add {book}");
        let read = board.read_of(book, &json!(new_id()));
        assert_eq!(read, code(expected), "read {book}");
        // The book is checked before the user is asked for a file.
        let body = json!({ "bookId": book });
        let chosen = board.app.invoke("choose_canvas_image", body);
        assert_eq!(chosen, code(expected), "choose {book}");
    };
    all("", "invalid_book_id");
    all("../x", "invalid_book_id");
    all("..\\..\\library", "invalid_book_id");
    all(&new_id(), "not_found");
    board.remove_book(true);
    all(&board.book, "not_found");
    assert_eq!(board.files(), [""; 0]);
}

#[test]
fn a_picture_comes_as_bytes_with_its_book() {
    let board = Board::new("raw");
    let main = board.app.main();
    let nameless = invoke_raw(LOCAL_URL, &main, "add_canvas_image", &[], png(4, 3));
    assert_eq!(nameless.map(|_| ()), code("invalid_book_id"));
    // As JSON the book has no header, and the bytes are not bytes.
    let as_json = json!({ "bookId": board.book, "bytes": png(4, 3) });
    let result = board.app.invoke("add_canvas_image", as_json);
    assert!(result.is_err(), "{result:?}");
    assert_eq!(board.files(), [""; 0]);
}

/// After a failed `fetch`, the window sends everything as JSON until the app is closed.
#[test]
fn a_picture_that_comes_as_text_is_kept_too() {
    let board = Board::new("as-text");
    let main = board.app.main();
    let headers = [("book-id", board.book.as_str())];
    let add = |text: String| invoke_text(&main, "add_canvas_image", &headers, text);
    // Every byte, and the three ways a text may end.
    for more in 0..3 {
        let mut bytes = png(4, 3);
        bytes.extend((0..=255).chain(0..more));
        let added: Value = add(base64(&bytes)).unwrap().deserialize().unwrap();
        assert_eq!(board.read(&added["id"]).unwrap(), bytes);
    }

    let kept = board.files();
    let good = base64(&png(4, 3));
    let cut = good[..good.len() - 1].to_owned();
    let spaced = good.replacen("iVBO", "iVBO\n   ", 1);
    for bad in [
        cut,
        spaced,
        format!("{good}="),
        format!("===={good}"),
        "é".repeat(4),
    ] {
        assert_eq!(add(bad.clone()).map(|_| ()), code("invalid_image"), "{bad}");
    }
    let mut heavy = png(4, 3);
    heavy.resize(10 * 1024 * 1024, 0);
    assert!(add(base64(&heavy)).is_ok());
    heavy.push(0);
    assert_eq!(add(base64(&heavy)).map(|_| ()), code("image_too_large"));
    assert_eq!(board.files().len(), kept.len() + 1);
}

#[test]
fn what_is_not_a_small_enough_picture_is_refused_and_leaves_nothing() {
    let board = Board::new("refused");
    let mut heavy = png(640, 480);
    heavy.resize(10 * 1024 * 1024 + 1, 0);
    for (bytes, expected) in [
        (Vec::new(), "invalid_image"),
        (b"GIF89a\x04\0\x03\0\0\0\0".to_vec(), "invalid_image"),
        (
            b"<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>".to_vec(),
            "invalid_image",
        ),
        (png(640, 480)[..20].to_vec(), "invalid_image"),
        (png(0, 480), "invalid_image"),
        (png(100_000, 100_000), "image_too_large"),
        (heavy, "image_too_large"),
    ] {
        let shown = String::from_utf8_lossy(&bytes[..bytes.len().min(24)]).into_owned();
        let result = board.add_to(&board.book, bytes);
        assert_eq!(result, code(expected), "{shown}");
    }
    assert_eq!(board.files(), [""; 0]);
}

#[test]
fn a_book_does_not_take_more_pictures_than_its_limit() {
    let board = Board::new("full");
    let other = add_book(&board.app, "Outro", BookFormat::Epub);
    for _ in 0..200 {
        board.add(png(4, 3));
    }
    let one_more = board.add_to(&board.book, png(4, 3));
    assert_eq!(one_more, code("canvas_images_full"));
    assert_eq!(board.files().len(), 200);
    // Each book has its own limit.
    board.add_to(&other, png(4, 3)).unwrap();
}

#[test]
fn only_a_picture_of_the_book_is_read() {
    let board = Board::new("read");
    let other = add_book(&board.app, "Outro", BookFormat::Epub);
    let mine = board.add(png(4, 3));
    let theirs = board.add_to(&other, png(8, 6)).unwrap()["id"].clone();
    for bad in ["", "x", "../x", "..\\readyomu.db", "../../readyomu.db"] {
        assert_eq!(board.read(&json!(bad)), code("invalid_value"), "{bad}");
    }
    assert_eq!(board.read(&json!(new_id())), code("not_found"));
    assert_eq!(board.read(&theirs), code("not_found"));
    assert_eq!(board.read(&mine).unwrap(), png(4, 3));
    // Someone deleted the file: the board still opens.
    fs::remove_file(board.images_dir().join(board.file(&mine, "png"))).unwrap();
    assert_eq!(board.read(&mine), code("not_found"));
}

#[test]
fn a_picture_that_cannot_be_written_is_not_in_the_book() {
    let board = Board::new("unwritable");
    // A file where the folder should be.
    fs::write(board.images_dir(), "in the way").unwrap();
    let result = board.add_to(&board.book, png(4, 3));
    assert_eq!(result, code("database_error"));
    let conn = rusqlite::Connection::open(board.dir.join("readyomu.db")).unwrap();
    let rows = conn.query_row("SELECT count(*) FROM canvas_images", [], |row| {
        row.get::<_, u32>(0)
    });
    assert_eq!(rows.map_err(|error| error.to_string()), Ok(0));
}

// --- What becomes of the files ---

#[test]
fn deleting_the_card_keeps_the_picture_until_the_next_start() {
    let board = Board::new("undo");
    let image = board.add(png(4, 3));
    let card = image_card(&image);
    board.save(json!({ "nodes": [card] })).unwrap();
    board.save(json!({ "removedNodes": [card["id"]] })).unwrap();
    // Undoing brings the card back, with its picture.
    assert_eq!(board.read(&image).unwrap(), png(4, 3));
    board.save(json!({ "nodes": [card] })).unwrap();
    assert_eq!(board.nodes(), json!([card]));

    board.save(json!({ "removedNodes": [card["id"]] })).unwrap();
    let board = board.restart();
    assert_eq!(board.read(&image), code("not_found"));
    assert_eq!(board.files(), [""; 0]);
}

#[test]
fn starting_clears_only_what_no_card_shows() {
    let board = Board::new("clean");
    let (used, unused) = (board.add(png(4, 3)), board.add(png(8, 6)));
    board.save(json!({ "nodes": [image_card(&used)] })).unwrap();
    // What a crash or an older removal may leave behind.
    let (images, nobody) = (board.images_dir(), new_id());
    let mine = images.join(&board.book);
    fs::write(mine.join(format!("{}.part", new_id())), "half").unwrap();
    fs::write(mine.join(format!("{}.png", new_id())), "no row").unwrap();
    fs::create_dir_all(images.join(&nobody)).unwrap();
    fs::write(images.join(&nobody).join("a.png"), "no book").unwrap();

    let board = board.restart();
    assert_eq!(board.read(&used).unwrap(), png(4, 3));
    assert_eq!(board.read(&unused), code("not_found"));
    assert_eq!(board.files(), [board.file(&used, "png")]);
    assert!(!images.join(&nobody).exists());
}

#[test]
fn a_removed_book_keeps_its_pictures_with_its_notes() {
    let board = Board::new("remove-keep");
    let image = board.add(png(4, 3));
    let card = image_card(&image);
    board.save(json!({ "nodes": [card] })).unwrap();
    board.remove_book(true);

    // The next start does not take it for one that nobody uses.
    let board = board.restart();
    let again = new_book("Livro", BookFormat::Epub);
    let again = store(&board.app).library.add_book(&again);
    assert_eq!(again.unwrap(), Added::Restored(board.book.clone()));
    assert_eq!(board.nodes(), json!([card]));
    assert_eq!(board.read(&image).unwrap(), png(4, 3));
}

#[test]
fn removing_a_book_with_its_notes_deletes_its_pictures() {
    let board = Board::new("remove-delete");
    let other = add_book(&board.app, "Outro", BookFormat::Epub);
    let image = board.add(png(4, 3));
    board
        .save(json!({ "nodes": [image_card(&image)] }))
        .unwrap();
    let theirs = board.add_to(&other, png(8, 6)).unwrap()["id"].clone();
    board.remove_book(false);
    let left = format!("{other}/{}.png", theirs.as_str().unwrap());
    assert_eq!(board.files(), [left]);
    assert!(!board.images_dir().join(&board.book).exists());
}

// --- The cards ---

#[test]
fn pages_pictures_and_shapes_are_still_there_after_restarting() {
    let board = Board::of("cards", BookFormat::Pdf);
    let (photo, picture) = (board.add(png(900, 1200)), board.add(jpeg(800, 600)));
    let page = json!({ "kind": "page", "imageId": photo, "place": pdf_place(3) });
    let frame = node(json!({ "kind": "group", "body": "Ideias", "w": 600.0, "h": 400.0 }));
    let nodes = json!([
        frame,
        node(page),
        with(
            &image_card(&picture),
            json!({ "groupId": frame["id"], "color": "pink" })
        ),
        shape("rectangle", "Causa"),
        with(&shape("ellipse", ""), json!({ "color": "#a0b1c2" })),
        shape("diamond", "Decisão?"),
    ]);
    let arrow = json!({
        "id": new_id(), "fromId": nodes[3]["id"], "toId": nodes[5]["id"], "label": "leva a",
    });
    board
        .save(json!({ "nodes": nodes, "edges": [arrow] }))
        .unwrap();

    // The place comes back with its name, for the board of a closed book.
    let named = with(&pdf_place(3), json!({ "chapter": null, "page": 4 }));
    let mut expected = nodes.clone();
    expected[1]["place"] = named;
    assert_eq!(board.nodes(), expected);
    let board = board.restart();
    assert_eq!(board.nodes(), expected);
}

#[test]
fn a_page_of_an_epub_or_a_txt_is_the_text_on_the_screen() {
    // A TXT is a single segment.
    for (test, format, segment) in [("epub", BookFormat::Epub, 2), ("txt", BookFormat::Txt, 0)] {
        let board = Board::of(test, format);
        let place = with(&text_place(), json!({ "segment": segment }));
        let page = json!({ "kind": "page", "place": place, "body": "Uma noite destas" });
        let page = node(page);
        // A page may have only a picture.
        let empty = with(&page, json!({ "id": new_id(), "body": "" }));
        board.save(json!({ "nodes": [page, empty] })).unwrap();
        let named = with(&place, json!({ "chapter": null, "page": null }));
        let expected = |card: &Value| with(card, json!({ "place": named }));
        assert_eq!(board.nodes(), json!([expected(&page), expected(&empty)]));

        let long = json!({ "id": new_id(), "body": "a".repeat(32_001) });
        let result = board.save(json!({ "nodes": [with(&page, long)] }));
        assert_eq!(result, code("canvas_text_too_long"), "{test}");
    }
}

#[test]
fn a_card_that_is_saved_as_it_came_does_not_change() {
    let board = Board::of("round-trip", BookFormat::Pdf);
    let photo = board.add(png(900, 1200));
    let page = json!({ "kind": "page", "imageId": photo, "place": pdf_place(0) });
    board.save(json!({ "nodes": [node(page)] })).unwrap();
    let nodes = board.nodes();
    assert_eq!(nodes[0]["place"]["page"], 1);
    // With the names of the place, which are not the window's to say.
    let mut lying = nodes.clone();
    lying[0]["place"]["chapter"] = json!("Outro capítulo");
    board.save(json!({ "nodes": lying })).unwrap();
    assert_eq!(board.nodes(), nodes);
}

#[test]
fn each_kind_of_card_has_only_what_it_shows() {
    let epub = Board::new("fields-epub");
    let pdf = Board::of("fields-pdf", BookFormat::Pdf);
    let image = epub.add(png(4, 3));
    let photo = pdf.add(png(4, 3));
    for (board, bad) in [
        (&epub, json!({ "kind": "image" })),
        (
            &epub,
            json!({ "kind": "image", "imageId": image, "body": "x" }),
        ),
        (
            &epub,
            json!({ "kind": "image", "imageId": image, "shape": "ellipse" }),
        ),
        (
            &epub,
            json!({ "kind": "image", "imageId": image, "place": text_place() }),
        ),
        (&epub, json!({ "kind": "text", "imageId": image })),
        (&epub, json!({ "kind": "group", "imageId": image })),
        (&epub, json!({ "kind": "shape" })),
        (&epub, json!({ "kind": "shape", "shape": "star" })),
        (
            &epub,
            json!({ "kind": "shape", "shape": "ellipse", "imageId": image }),
        ),
        (
            &epub,
            json!({ "kind": "shape", "shape": "ellipse", "place": text_place() }),
        ),
        (&epub, json!({ "kind": "text", "shape": "ellipse" })),
        // A text may have a place of its book, but not of another format.
        (&epub, json!({ "kind": "text", "place": pdf_place(0) })),
        (&pdf, json!({ "kind": "text", "place": text_place() })),
        (&epub, json!({ "kind": "group", "place": text_place() })),
        (&epub, json!({ "kind": "page", "body": "x" })),
        // The photo is only of a PDF, whose page has no text here.
        (
            &epub,
            json!({ "kind": "page", "place": text_place(), "imageId": image }),
        ),
        (&pdf, json!({ "kind": "page", "place": pdf_place(0) })),
        (
            &pdf,
            json!({ "kind": "page", "place": pdf_place(0), "body": "x" }),
        ),
        (
            &pdf,
            json!({ "kind": "page", "place": pdf_place(0), "imageId": photo, "body": "x" }),
        ),
        (&epub, json!({ "kind": "image", "imageId": "../x" })),
    ] {
        let result = board.save(json!({ "nodes": [node(bad.clone())] }));
        let misplaced = bad["kind"] == "text" && !bad["place"].is_null();
        let refused = if misplaced {
            "invalid_anchor"
        } else {
            "invalid_value"
        };
        assert_eq!(result, code(refused), "{bad}");
    }
    let long = shape("ellipse", &"a".repeat(32_001));
    let result = epub.save(json!({ "nodes": [long] }));
    assert_eq!(result, code("canvas_text_too_long"));
    assert_eq!(epub.nodes(), json!([]));
    assert_eq!(pdf.nodes(), json!([]));
}

/// The AI writes a text and keeps where in the book it comes from.
#[test]
fn a_text_card_may_have_a_place_in_the_book() {
    let epub = Board::new("text-place");
    let pdf = Board::of("text-place-pdf", BookFormat::Pdf);
    for (board, place) in [(&epub, text_place()), (&pdf, pdf_place(3))] {
        let card = node(json!({ "body": "Capitu", "place": place }));
        assert_eq!(board.save(json!({ "nodes": [card] })), Ok(Value::Null));
        let shown = &board.nodes()[0];
        for field in ["segment", "offset", "anchor"] {
            assert_eq!(shown["place"][field], place[field], "{field}");
        }
        assert_eq!(shown["body"], "Capitu");
    }
}

/// A sheet split in two: `x` tells the half, as in a note.
#[test]
fn a_page_of_a_pdf_keeps_its_half() {
    let pdf = Board::of("half", BookFormat::Pdf);
    let photo = pdf.add(png(4, 3));
    let half = |x: f64| {
        let anchor = json!({ "page": 1, "y": 0.0, "x": x });
        let place = json!({ "segment": 1, "offset": 0, "anchor": anchor });
        json!({ "nodes": [node(json!({ "kind": "page", "imageId": photo, "place": place }))] })
    };
    pdf.save(half(0.75)).unwrap();
    assert_eq!(pdf.nodes()[0]["place"]["anchor"]["x"], json!(0.75));
    assert_eq!(pdf.save(half(1.5)), code("invalid_anchor"));
    assert_eq!(pdf.nodes()[0]["place"]["anchor"]["x"], json!(0.75));
}

#[test]
fn a_page_must_be_of_the_book() {
    let epub = Board::new("place-epub");
    let pdf = Board::of("place-pdf", BookFormat::Pdf);
    let photo = pdf.add(png(4, 3));
    let elsewhere = json!({ "segment": 3, "offset": 0, "anchor": { "page": 4, "y": 0.0 } });
    let page_of_pdf = |place: Value| json!({ "kind": "page", "imageId": photo, "place": place });
    let anchor = |anchor: Value| with(&text_place(), json!({ "anchor": anchor }));
    for (board, bad) in [
        (&epub, json!({ "kind": "page", "place": pdf_place(0) })),
        (
            &epub,
            json!({ "kind": "page", "place": anchor(json!({ "cfi": "x" })) }),
        ),
        (
            &epub,
            json!({ "kind": "page", "place": anchor(Value::Null) }),
        ),
        (&pdf, page_of_pdf(text_place())),
        (&pdf, page_of_pdf(pdf_place(PAGES))),
        (&pdf, page_of_pdf(elsewhere)),
    ] {
        let result = board.save(json!({ "nodes": [node(bad.clone())] }));
        assert_eq!(result, code("invalid_anchor"), "{bad}");
    }
    let before = with(&text_place(), json!({ "offset": -1 }));
    let bad = node(json!({ "kind": "page", "place": before }));
    let result = epub.save(json!({ "nodes": [bad] }));
    assert_eq!(result, code("invalid_value"));
    assert_eq!(epub.nodes(), json!([]));
}

#[test]
fn a_card_shows_only_a_picture_of_its_own_book() {
    let board = Board::new("other-book");
    let other = add_book(&board.app, "Outro", BookFormat::Epub);
    let theirs = board.add_to(&other, png(4, 3)).unwrap()["id"].clone();
    let good = shape("ellipse", "novo");
    for image in [theirs, json!(new_id())] {
        let nodes = json!([good, image_card(&image)]);
        let result = board.save(json!({ "nodes": nodes }));
        assert_eq!(result, code("not_found"), "{image}");
    }
    // All or nothing.
    assert_eq!(board.nodes(), json!([]));
}
