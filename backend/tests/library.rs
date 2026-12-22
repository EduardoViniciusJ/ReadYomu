//! The library and reader commands, called the way the window calls them.

#[path = "../../crates/formats/tests/common/mod.rs"]
mod fixtures;

use std::{
    fs,
    path::{Path, PathBuf},
};

use fixtures::{CHAPTER_2, Epub};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Database, NewBook, Segment, Store, new_id};
use serde_json::{Value, json};
use tauri::{
    App, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody, InvokeResponseBody},
    test::{MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

const LOCAL_URL: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};
const PIECE: u64 = 4 * 1024 * 1024;

struct Setup {
    app: App<MockRuntime>,
    main: WebviewWindow<MockRuntime>,
    library: PathBuf,
}

/// The app running on an empty data folder inside `target/`. Never the user's folder.
fn setup(test: &str) -> Setup {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("library-{test}"));
    let _ = fs::remove_dir_all(&dir);
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    readyomu_lib::start(app.handle(), &dir).expect("app starts");
    Setup {
        main: app.get_webview_window("main").expect("main window is open"),
        app,
        library: dir.join("library"),
    }
}

fn call(
    url: &str,
    window: &WebviewWindow<MockRuntime>,
    cmd: &str,
    body: Value,
) -> Result<InvokeResponseBody, Value> {
    let request = InvokeRequest {
        cmd: cmd.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: url.parse().unwrap(),
        body: InvokeBody::Json(body),
        headers: Default::default(),
        invoke_key: tauri::test::INVOKE_KEY.to_string(),
    };
    get_ipc_response(window, request)
}

impl Setup {
    fn store(&self) -> &Store {
        self.app.state::<Database>().inner().store().unwrap()
    }

    /// A command that answers JSON.
    fn json(&self, cmd: &str, body: Value) -> Result<Value, Value> {
        call(LOCAL_URL, &self.main, cmd, body).map(|body| body.deserialize().unwrap())
    }

    /// A command that answers raw bytes.
    fn bytes(&self, cmd: &str, body: Value) -> Result<Vec<u8>, Value> {
        call(LOCAL_URL, &self.main, cmd, body).map(|body| match body {
            InvokeResponseBody::Raw(bytes) => bytes,
            InvokeResponseBody::Json(json) => panic!("not raw bytes: {json}"),
        })
    }

    /// A book in the databases and its copy in the library folder.
    fn add(&self, format: BookFormat, title: &str, original: &[u8]) -> String {
        let id = new_id();
        self.store()
            .library
            .add_book(&book(&id, format, title))
            .unwrap();
        let segment = Segment {
            href: None,
            text: "Texto.".into(),
            needs_ocr: false,
        };
        self.store().content.save(&id, 1, &[segment], &[]).unwrap();
        fs::create_dir_all(self.library.join(&id)).unwrap();
        fs::write(self.original(&id, format), original).unwrap();
        id
    }

    fn original(&self, id: &str, format: BookFormat) -> PathBuf {
        self.library
            .join(id)
            .join(format!("original.{}", format.tag()))
    }

    fn file(&self, id: &str, path: &str) -> Result<Vec<u8>, Value> {
        self.bytes("read_book_file", json!({ "bookId": id, "path": path }))
    }

    fn range(&self, id: &str, begin: i64, end: i64) -> Result<Vec<u8>, Value> {
        let body = json!({ "bookId": id, "begin": begin, "end": end });
        self.bytes("read_book_range", body)
    }

    fn save_position(&self, id: &str, position: Value) -> Result<Value, Value> {
        let body = json!({ "bookId": id, "position": position });
        self.json("save_reading_position", body)
    }

    fn library_entries(&self) -> usize {
        fs::read_dir(&self.library).map_or(0, Iterator::count)
    }
}

fn book(id: &str, format: BookFormat, title: &str) -> NewBook {
    NewBook {
        id: id.into(),
        file_hash: format!("hash of {title}"),
        format,
        title: title.into(),
        author: Some("Autora".into()),
        language: Some("pt-BR".into()),
        page_count: (format == BookFormat::Pdf).then_some(7),
        has_cover: false,
        needs_ocr: false,
    }
}

fn code<T>(code: &str) -> Result<T, Value> {
    Err(json!({ "code": code }))
}

/// What the reader sends when it moves.
fn step(cfi: &str, progress: f64, start: (i64, i64), end: (i64, i64), by: &str) -> Value {
    json!({
        "cfi": cfi,
        "progress": progress,
        "segment": start.0,
        "offset": start.1,
        "visibleEnd": { "segment": end.0, "offset": end.1 },
        "arrivedBy": by
    })
}

/// Each new command with valid arguments for the book `id`.
fn commands(id: &str) -> Vec<(&'static str, Value)> {
    let position = step("", 0.5, (0, 0), (0, 5), "reading");
    vec![
        ("list_books", json!({})),
        ("open_book", json!({ "bookId": id })),
        ("remove_book", json!({ "bookId": id, "keepNotes": false })),
        ("list_book_files", json!({ "bookId": id })),
        ("read_book_file", json!({ "bookId": id, "path": "" })),
        (
            "read_book_range",
            json!({ "bookId": id, "begin": 0, "end": 1 }),
        ),
        ("get_reading_position", json!({ "bookId": id })),
        (
            "save_reading_position",
            json!({ "bookId": id, "position": position }),
        ),
    ]
}

#[test]
fn only_the_local_main_window_may_call_the_commands() {
    let setup = setup("acl");
    let id = setup.add(BookFormat::Txt, "Livro", b"texto");
    let other = WebviewWindowBuilder::new(&setup.app, "other", WebviewUrl::default())
        .build()
        .expect("window opens");
    for (cmd, body) in commands(&id) {
        for (url, window) in [(LOCAL_URL, &other), ("https://example.com", &setup.main)] {
            let Err(error) = call(url, window, cmd, body.clone()) else {
                panic!("{cmd} must be denied");
            };
            let error = error.to_string();
            assert!(error.contains("not allowed"), "{cmd}: {error}");
            // What a command missing from the manifest answers.
            assert!(!error.contains("Command not found"), "{cmd}: {error}");
        }
    }
    assert_eq!(setup.store().library.books().unwrap().len(), 1);
}

#[test]
fn a_bad_book_id_is_refused_by_every_command() {
    let setup = setup("bad-id");
    let missing = new_id();
    let simple = missing.replace('-', "");
    let cases = [
        ("", "invalid_book_id"),
        ("../../../readyomu.db", "invalid_book_id"),
        (simple.as_str(), "invalid_book_id"),
        (missing.as_str(), "not_found"),
    ];
    for (id, expected) in cases {
        for (cmd, body) in commands(id).into_iter().skip(1) {
            let error = call(LOCAL_URL, &setup.main, cmd, body).err();
            assert_eq!(error, Some(json!({ "code": expected })), "{cmd} {id:?}");
        }
    }
}

#[test]
fn list_books_sends_what_the_library_shows() {
    let setup = setup("list");
    assert_eq!(setup.json("list_books", json!({})), Ok(json!([])));
    let second = setup.add(BookFormat::Txt, "Zebra", b"z");
    let first = setup.add(BookFormat::Pdf, "Água", b"%PDF");

    let books = setup.json("list_books", json!({})).unwrap();
    let imported_at = setup.store().library.book(&first).unwrap().created_at;
    let expected = json!({
        "id": first, "title": "Água", "author": "Autora", "language": "pt-BR",
        "format": "pdf", "status": "unread", "progress": 0.0, "lastOpenedAt": null,
        "importedAt": imported_at, "pageCount": 7, "noSpoiler": false,
    });
    assert_eq!(books[0], expected);
    assert_eq!(books[1]["id"], second.as_str());
    assert_eq!(books[1]["pageCount"], Value::Null);
}

#[test]
fn open_book_marks_it_as_being_read() {
    use readyomu_domain::BookStatus;
    let setup = setup("open");
    let id = setup.add(BookFormat::Txt, "Livro", b"texto");

    let opened = setup.json("open_book", json!({ "bookId": id })).unwrap();
    assert_eq!(opened["status"], "reading");
    assert!(opened["lastOpenedAt"].is_i64());

    // A finished book stays finished.
    let library = &setup.store().library;
    library.set_status(&id, BookStatus::Finished).unwrap();
    let opened = setup.json("open_book", json!({ "bookId": id })).unwrap();
    assert_eq!(opened["status"], "finished");
}

#[test]
fn remove_book_keeps_the_notes_when_asked() {
    let setup = setup("remove-keep");
    let id = setup.add(BookFormat::Txt, "Livro", b"texto");
    let position = step("epubcfi(/6/4)", 0.5, (0, 10), (0, 20), "reading");
    setup.save_position(&id, position).unwrap();

    let body = json!({ "bookId": id, "keepNotes": true });
    assert_eq!(setup.json("remove_book", body.clone()), Ok(Value::Null));

    assert_eq!(setup.json("list_books", json!({})), Ok(json!([])));
    assert_eq!(setup.library_entries(), 0, "the copy leaves the disk");
    let store = setup.store();
    assert!(store.library.book(&id).unwrap().removed);
    assert!(store.library.position(&id).unwrap().is_some());
    assert_eq!(store.content.extractor_version(&id).unwrap(), None);

    // Once removed, no command reaches it: not even to delete what was kept.
    for (cmd, body) in commands(&id).into_iter().skip(1) {
        let error = call(LOCAL_URL, &setup.main, cmd, body).err();
        assert_eq!(error, Some(json!({ "code": "not_found" })), "{cmd}");
    }
    assert!(store.library.position(&id).unwrap().is_some());
}

#[test]
fn remove_book_deletes_everything_when_asked() {
    let setup = setup("remove-delete");
    let id = setup.add(BookFormat::Txt, "Livro", b"texto");
    let other = setup.add(BookFormat::Txt, "Outro", b"outro");
    let position = step("", 0.5, (0, 10), (0, 20), "reading");
    setup.save_position(&id, position).unwrap();

    let body = json!({ "bookId": id, "keepNotes": false });
    assert_eq!(setup.json("remove_book", body), Ok(Value::Null));

    let store = setup.store();
    assert_eq!(store.library.book(&id).unwrap_err().code(), "not_found");
    assert_eq!(store.library.position(&id).unwrap(), None);
    assert!(!setup.library.join(&id).exists());
    assert_eq!(setup.file(&other, ""), Ok(b"outro".to_vec()));
}

#[test]
fn remove_book_works_when_the_copy_is_already_gone() {
    let setup = setup("remove-gone");
    let id = setup.add(BookFormat::Txt, "Livro", b"texto");
    fs::remove_dir_all(setup.library.join(&id)).unwrap();
    let body = json!({ "bookId": id, "keepNotes": false });
    assert_eq!(setup.json("remove_book", body), Ok(Value::Null));
}

#[test]
fn epub_files_are_listed_and_read_one_by_one() {
    let setup = setup("epub");
    let id = setup.add(BookFormat::Epub, "Livro", &Epub::valid().bytes());

    let files = setup.json("list_book_files", json!({ "bookId": id }));
    let files = files.unwrap().as_array().unwrap().clone();
    let chapter = json!({ "path": "OEBPS/Text/ch2.xhtml", "size": CHAPTER_2.len() });
    assert!(files.contains(&chapter), "{files:?}");

    let bytes = setup.file(&id, "OEBPS/Text/ch2.xhtml");
    assert_eq!(bytes, Ok(CHAPTER_2.as_bytes().to_vec()));
}

#[test]
fn only_files_inside_the_epub_can_be_read() {
    let setup = setup("epub-paths");
    let id = setup.add(BookFormat::Epub, "Livro", &Epub::valid().bytes());
    let on_disk = setup.original(&id, BookFormat::Epub);
    for path in [
        "missing.xhtml",
        "../original.epub",
        "OEBPS/../mimetype",
        on_disk.to_str().unwrap(),
    ] {
        assert_eq!(setup.file(&id, path), code("invalid_path"), "{path}");
    }
    assert_eq!(setup.file(&id, ""), code("wrong_format"));
}

#[test]
fn an_epub_file_that_expands_too_much_is_refused() {
    let setup = setup("epub-bomb");
    let bomb = Epub::valid().file("OEBPS/bomb.css", vec![0; 64 * 1024 * 1024 + 1]);
    let id = setup.add(BookFormat::Epub, "Livro", &bomb.bytes());
    assert_eq!(setup.file(&id, "OEBPS/bomb.css"), code("file_too_large"));
}

#[test]
fn a_damaged_or_missing_copy_is_reported() {
    let setup = setup("damaged");
    let id = setup.add(BookFormat::Epub, "Livro", b"not a zip");
    let list = || setup.json("list_book_files", json!({ "bookId": id }));
    assert_eq!(list(), code("invalid_book"));
    assert_eq!(setup.file(&id, "mimetype"), code("invalid_book"));

    fs::remove_dir_all(setup.library.join(&id)).unwrap();
    assert_eq!(list(), code("book_file_missing"));
    assert_eq!(setup.file(&id, "mimetype"), code("book_file_missing"));
    let pdf = setup.add(BookFormat::Pdf, "PDF", b"%PDF");
    fs::remove_dir_all(setup.library.join(&pdf)).unwrap();
    assert_eq!(setup.range(&pdf, 0, 1), code("book_file_missing"));
}

#[test]
fn a_txt_is_a_single_file() {
    let setup = setup("txt");
    let id = setup.add(BookFormat::Txt, "Livro", "Coração".as_bytes());
    let files = setup.json("list_book_files", json!({ "bookId": id }));
    assert_eq!(files, Ok(json!([])));
    assert_eq!(setup.file(&id, ""), Ok("Coração".as_bytes().to_vec()));
    assert_eq!(setup.file(&id, "original.txt"), code("invalid_path"));
    assert_eq!(setup.range(&id, 0, 1), code("wrong_format"));
}

/// What `read_book_range` answers: the file size in 8 bytes, then the bytes.
fn piece(size: u64, bytes: &[u8]) -> Vec<u8> {
    [&size.to_le_bytes(), bytes].concat()
}

#[test]
fn a_pdf_is_read_in_pieces() {
    let setup = setup("pdf");
    let id = setup.add(BookFormat::Pdf, "Livro", b"0123456789");
    assert_eq!(setup.range(&id, 2, 5), Ok(piece(10, b"234")));
    assert_eq!(setup.range(&id, 8, 100), Ok(piece(10, b"89")));
    assert_eq!(setup.range(&id, 0, 0), Ok(piece(10, b"")));
    assert_eq!(setup.range(&id, 10, 12), Ok(piece(10, b"")));

    assert_eq!(setup.file(&id, ""), code("wrong_format"));
    let files = setup.json("list_book_files", json!({ "bookId": id }));
    assert_eq!(files, Ok(json!([])));
}

#[test]
fn bad_pdf_ranges_are_refused() {
    let setup = setup("pdf-ranges");
    let id = setup.add(BookFormat::Pdf, "Livro", b"0123456789");
    let piece_size = PIECE as i64;
    for (begin, end) in [
        (5, 2),
        (-1, 2),
        (11, 12),
        (0, piece_size + 1),
        (0, i64::MAX),
    ] {
        assert_eq!(
            setup.range(&id, begin, end),
            code("invalid_range"),
            "{begin}..{end}"
        );
    }
    assert_eq!(
        setup.range(&id, 0, piece_size),
        Ok(piece(10, b"0123456789"))
    );
}

#[test]
fn the_reading_position_is_saved_and_restored() {
    let setup = setup("position");
    let epub = setup.add(BookFormat::Epub, "EPUB", &Epub::valid().bytes());
    let pdf = setup.add(BookFormat::Pdf, "PDF", b"%PDF");
    let read = |id: &str| setup.json("get_reading_position", json!({ "bookId": id }));
    assert_eq!(read(&epub), Ok(Value::Null));

    let in_epub = step("epubcfi(/6/4)", 0.25, (2, 40), (2, 900), "reading");
    assert_eq!(setup.save_position(&epub, in_epub), Ok(Value::Null));
    assert_eq!(
        read(&epub),
        Ok(json!({ "cfi": "epubcfi(/6/4)", "progress": 0.25, "segment": 2, "offset": 40 }))
    );

    let in_pdf = step("", 0.5, (3, 1000), (4, 800), "reading");
    assert_eq!(setup.save_position(&pdf, in_pdf), Ok(Value::Null));
    assert_eq!(
        read(&pdf),
        Ok(json!({ "cfi": "", "progress": 0.5, "segment": 3, "offset": 1000 }))
    );

    let books = setup.json("list_books", json!({})).unwrap();
    assert_eq!(books[0]["progress"], 0.25);
}

#[test]
fn bad_positions_are_refused() {
    let setup = setup("bad-position");
    let id = setup.add(BookFormat::Pdf, "PDF", b"%PDF");
    let long = "x".repeat(4097);
    for position in [
        step("", 1.5, (0, 0), (0, 0), "reading"),
        step("", -0.1, (0, 0), (0, 0), "reading"),
        step(&long, 0.5, (0, 0), (0, 0), "reading"),
        step("", 0.5, (-1, 0), (0, 0), "reading"),
        step("", 0.5, (5_000_000_000, 0), (5_000_000_000, 0), "reading"),
        step("", 0.5, (1, 1001), (2, 0), "reading"),
        step("", 0.5, (1, 0), (1, 1001), "reading"),
        step("", 0.5, (1, 500), (1, 499), "reading"),
        step("", 0.5, (1, 0), (1, 500), "teleport"),
    ] {
        assert_eq!(setup.save_position(&id, position), code("invalid_value"));
    }
    assert_eq!(setup.store().library.position(&id).unwrap(), None);
}

#[test]
fn only_reading_in_sequence_moves_the_spoiler_limit() {
    let setup = setup("reached");
    let id = setup.add(BookFormat::Txt, "Livro", b"texto");
    let reached = |start, end, by| {
        let moved = step("", 0.5, start, end, by);
        setup.save_position(&id, moved).unwrap();
        let saved = setup.store().library.position(&id).unwrap().unwrap();
        (saved.reached.segment, saved.reached.offset)
    };
    assert_eq!(reached((0, 0), (0, 100), "reading"), (0, 100));
    assert_eq!(reached((0, 100), (0, 200), "reading"), (0, 200));
    assert_eq!(reached((0, 9000), (0, 9100), "jump"), (0, 200));
    assert_eq!(reached((0, 9100), (0, 9200), "reading"), (0, 200));
    assert_eq!(reached((0, 100), (0, 200), "jump"), (0, 200));
    assert_eq!(reached((0, 200), (0, 300), "reading"), (0, 300));
}

#[test]
fn a_removed_book_comes_back_with_its_notes() {
    let setup = setup("restore");
    let id = setup.add(BookFormat::Txt, "Livro", b"texto");
    let position = step("", 0.5, (0, 10), (0, 20), "reading");
    setup.save_position(&id, position).unwrap();
    let body = json!({ "bookId": id, "keepNotes": true });
    setup.json("remove_book", body).unwrap();

    let again = book(&new_id(), BookFormat::Txt, "Livro");
    setup.store().library.add_book(&again).unwrap();
    let books = setup.json("list_books", json!({})).unwrap();
    assert_eq!(books[0]["id"], id.as_str());
    assert_eq!(books[0]["progress"], 0.5);
}
