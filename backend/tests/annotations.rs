//! The highlight and note commands, called the way the window calls them.

#[path = "../../crates/formats/tests/common/mod.rs"]
mod fixtures;

use std::{fs, path::Path};

use readyomu_domain::BookFormat;
use readyomu_lib::import::{library_dir, original_path};
use readyomu_lib::store::{Added, Database, NewBook, Segment, Store, TocEntry, new_id};
use serde_json::{Value, json};
use tauri::{
    App, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

const LOCAL_URL: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};
const CFI: &str = "epubcfi(/6/4!/4/2,/1:0,/1:9)";

struct Setup {
    app: App<MockRuntime>,
    main: WebviewWindow<MockRuntime>,
}

/// The app running on an empty data folder inside `target/`. Never the user's folder.
fn setup(test: &str) -> Setup {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("annotations-{test}"));
    let _ = fs::remove_dir_all(&dir);
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    readyomu_lib::start(app.handle(), &dir).expect("app starts");
    let main = app.get_webview_window("main").expect("main window is open");
    Setup { app, main }
}

fn call(
    url: &str,
    window: &WebviewWindow<MockRuntime>,
    cmd: &str,
    body: Value,
) -> Result<Value, Value> {
    let request = InvokeRequest {
        cmd: cmd.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: url.parse().unwrap(),
        body: InvokeBody::Json(body),
        headers: Default::default(),
        invoke_key: tauri::test::INVOKE_KEY.to_string(),
    };
    get_ipc_response(window, request).map(|body| body.deserialize().unwrap())
}

fn new_book(format: BookFormat, title: &str) -> NewBook {
    NewBook {
        id: new_id(),
        file_hash: format!("hash of {title}"),
        format,
        title: title.into(),
        author: None,
        language: None,
        page_count: (format == BookFormat::Pdf).then_some(7),
        has_cover: false,
        needs_ocr: false,
    }
}

impl Setup {
    fn store(&self) -> &Store {
        self.app.state::<Database>().inner().store().unwrap()
    }

    fn add(&self, format: BookFormat, title: &str) -> String {
        let book = new_book(format, title);
        assert_eq!(self.store().library.add_book(&book).unwrap(), Added::New);
        book.id
    }

    fn call(&self, cmd: &str, body: Value) -> Result<Value, Value> {
        call(LOCAL_URL, &self.main, cmd, body)
    }

    /// Creates a yellow highlight and returns it.
    fn highlight(&self, book_id: &str, place: Value) -> Result<Value, Value> {
        let body = json!({ "bookId": book_id, "place": place, "color": "yellow" });
        self.call("create_highlight", body)
    }

    fn note(&self, book_id: &str, place: Value, text: &str) -> Result<Value, Value> {
        let body = json!({ "bookId": book_id, "place": place, "body": text });
        self.call("create_note", body)
    }

    fn list(&self, cmd: &str, book_id: &str) -> Vec<Value> {
        let listed = self.call(cmd, json!({ "bookId": book_id })).unwrap();
        listed.as_array().unwrap().clone()
    }
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

/// A place in an EPUB.
fn place(segment: i64, offset: i64, quote: &str) -> Value {
    json!({
        "segment": segment, "offset": offset, "anchor": { "cfi": CFI },
        "quote": quote, "prefix": "antes ", "suffix": " depois",
    })
}

fn note_place(segment: i64, offset: i64) -> Value {
    json!({ "segment": segment, "offset": offset, "anchor": { "cfi": CFI } })
}

/// Commands that take a book, with valid arguments.
fn book_commands(book_id: &str) -> Vec<(&'static str, Value)> {
    let highlight = json!({ "bookId": book_id, "place": place(0, 0, "a"), "color": "pink" });
    vec![
        ("list_highlights", json!({ "bookId": book_id })),
        ("create_highlight", highlight),
        ("list_notes", json!({ "bookId": book_id })),
        ("create_note", json!({ "bookId": book_id, "body": "nota" })),
        ("export_notes_markdown", json!({ "bookId": book_id })),
        ("export_notes_folder", json!({ "bookIds": [book_id] })),
    ]
}

/// Commands that take a highlight, with valid arguments.
fn highlight_commands(id: &str) -> Vec<(&'static str, Value)> {
    let new_place = json!({ "id": id, "place": place(1, 1, "b") });
    vec![
        ("set_highlight_color", json!({ "id": id, "color": "blue" })),
        ("set_highlight_note", json!({ "id": id, "note": "outra" })),
        ("move_highlight", new_place),
        ("mark_highlight_orphan", json!({ "id": id })),
        ("delete_highlight", json!({ "id": id })),
        (
            "undo_highlight_edit",
            json!({ "id": id, "editId": 1, "confirmed": false }),
        ),
    ]
}

/// Commands that take a note, with valid arguments.
fn note_commands(id: &str) -> Vec<(&'static str, Value)> {
    vec![
        ("edit_note", json!({ "id": id, "body": "outra" })),
        ("delete_note", json!({ "id": id })),
        (
            "undo_note_edit",
            json!({ "id": id, "editId": 1, "confirmed": false }),
        ),
    ]
}

#[test]
fn only_the_local_main_window_may_call_the_commands() {
    let setup = setup("acl");
    let id = setup.add(BookFormat::Epub, "Livro");
    let other = WebviewWindowBuilder::new(&setup.app, "other", WebviewUrl::default())
        .build()
        .expect("window opens");
    let commands = [
        book_commands(&id),
        highlight_commands(&id),
        note_commands(&id),
    ]
    .concat();
    assert_eq!(commands.len(), 15);
    for (cmd, body) in commands {
        for (url, window) in [(LOCAL_URL, &other), ("https://example.com", &setup.main)] {
            let error = call(url, window, cmd, body.clone()).expect_err(cmd);
            let error = error.to_string();
            assert!(error.contains("not allowed"), "{cmd}: {error}");
            // What a command missing from the manifest answers.
            assert!(!error.contains("Command not found"), "{cmd}: {error}");
        }
    }
}

#[test]
fn unknown_ids_are_refused_by_every_command() {
    let setup = setup("bad-id");
    let missing = new_id();
    for (id, expected) in [
        ("", "invalid_book_id"),
        ("../../../readyomu.db", "invalid_book_id"),
        (missing.as_str(), "not_found"),
    ] {
        for (cmd, body) in book_commands(id) {
            assert_eq!(setup.call(cmd, body), code(expected), "{cmd} {id:?}");
        }
    }
    for id in ["", "../../../readyomu.db", &missing] {
        for (cmd, body) in [highlight_commands(id), note_commands(id)].concat() {
            assert_eq!(setup.call(cmd, body), code("not_found"), "{cmd} {id:?}");
        }
    }
}

#[test]
fn a_highlight_is_created_and_listed() {
    let setup = setup("create");
    let book = setup.add(BookFormat::Epub, "Livro");
    let body = json!({
        "bookId": book, "place": place(2, 40, "coração 📚"), "color": "green", "note": "Reler",
    });
    let created = setup.call("create_highlight", body).unwrap();

    let expected = json!({
        "id": created["id"], "segment": 2, "offset": 40, "anchor": { "cfi": CFI },
        "quote": "coração 📚", "prefix": "antes ", "suffix": " depois", "color": "green",
        "note": "Reler", "orphan": false, "source": "user", "chapter": null, "page": null,
        "createdAt": created["createdAt"], "updatedAt": created["createdAt"],
    });
    assert_eq!(created, expected);
    assert_eq!(created["id"].as_str().unwrap().len(), 36);
    assert!(created["createdAt"].as_i64().unwrap() > 0);
    assert_eq!(setup.list("list_highlights", &book), [expected]);
}

#[test]
fn each_format_keeps_its_anchor() {
    let setup = setup("formats");
    let rects = json!([{ "x": 0.1, "y": 0.9, "w": 0.5, "h": 0.02 }]);
    let part = |page: u32| json!({ "page": page, "start": 3, "end": 9, "rects": rects });
    let epub = json!({ "cfi": CFI });
    let txt = json!({ "cfi": CFI, "start": 3, "end": 9 });
    let pdf = json!({ "parts": [part(5), part(6)] });
    for (format, segment, anchor) in [
        (BookFormat::Epub, 2, epub),
        (BookFormat::Txt, 0, txt),
        (BookFormat::Pdf, 5, pdf),
    ] {
        let book = setup.add(format, format.tag());
        let mut place = place(segment, 900, "trecho");
        place["anchor"] = anchor.clone();
        setup.highlight(&book, place).unwrap();
        let listed = setup.list("list_highlights", &book);
        assert_eq!(listed[0]["anchor"], anchor);
    }
}

#[test]
fn highlights_and_notes_come_in_reading_order() {
    let setup = setup("order");
    let book = setup.add(BookFormat::Epub, "Livro");
    let other = setup.add(BookFormat::Epub, "Outro");
    setup.highlight(&other, place(0, 0, "x")).unwrap();
    setup.note(&other, Value::Null, "x").unwrap();
    for (segment, offset, text) in [(10, 0, "c"), (2, 500, "b"), (2, 30, "a")] {
        let highlight = place(segment, offset, text);
        setup.highlight(&book, highlight).unwrap();
        let point = note_place(segment, offset);
        setup.note(&book, point, text).unwrap();
    }
    setup.note(&book, Value::Null, "do livro todo").unwrap();

    let texts = |cmd: &str, field: &str| -> Vec<String> {
        let listed = setup.list(cmd, &book);
        let text = |item: &Value| item[field].as_str().unwrap().to_owned();
        listed.iter().map(text).collect()
    };
    assert_eq!(texts("list_highlights", "quote"), ["a", "b", "c"]);
    let notes = texts("list_notes", "body");
    assert_eq!(notes, ["do livro todo", "a", "b", "c"]);
}

#[test]
fn color_and_note_of_a_highlight_change_alone() {
    let setup = setup("edit");
    let book = setup.add(BookFormat::Epub, "Livro");
    let mut expected = setup.highlight(&book, place(2, 40, "trecho")).unwrap();
    assert_eq!(expected["note"], Value::Null);
    let id = expected["id"].clone();
    for (cmd, field, sent, saved) in [
        (
            "set_highlight_color",
            "color",
            json!("orange"),
            json!("orange"),
        ),
        ("set_highlight_note", "note", json!("Reler"), json!("Reler")),
        ("set_highlight_note", "note", json!(" \n"), Value::Null),
        ("set_highlight_note", "note", json!("Outra"), json!("Outra")),
        ("set_highlight_note", "note", Value::Null, Value::Null),
    ] {
        let mut body = json!({ "id": id });
        body[field] = sent;
        assert_eq!(setup.call(cmd, body), Ok(Value::Null));
        let listed = setup.list("list_highlights", &book);
        assert!(listed[0]["updatedAt"].as_i64() >= expected["updatedAt"].as_i64());
        expected[field] = saved;
        expected["updatedAt"] = listed[0]["updatedAt"].clone();
        assert_eq!(listed, [expected.clone()]);
    }
}

#[test]
fn a_highlight_without_a_place_is_kept_until_it_gets_one() {
    let setup = setup("orphan");
    let book = setup.add(BookFormat::Epub, "Livro");
    let body = json!({
        "bookId": book, "place": place(2, 40, "trecho"), "color": "blue", "note": "Reler",
    });
    let created = setup.call("create_highlight", body).unwrap();
    let id = &created["id"];

    let marked = setup.call("mark_highlight_orphan", json!({ "id": id }));
    assert_eq!(marked, Ok(Value::Null));
    let lost = &setup.list("list_highlights", &book)[0];
    assert_eq!(lost["orphan"], true);
    for field in ["anchor", "quote", "note", "color", "segment"] {
        assert_eq!(lost[field], created[field], "{field}");
    }

    let mut new_place = place(3, 7, "trecho novo");
    new_place["anchor"] = json!({ "cfi": "epubcfi(/6/8!/4/2,/1:0,/1:9)" });
    let body = json!({ "id": id, "place": new_place });
    let moved = setup.call("move_highlight", body).unwrap();
    assert_eq!(moved["orphan"], false);
    for field in ["segment", "offset", "anchor", "quote", "prefix", "suffix"] {
        assert_eq!(moved[field], new_place[field], "{field}");
    }
    for field in ["id", "note", "color", "createdAt"] {
        assert_eq!(moved[field], created[field], "{field}");
    }
    assert_eq!(setup.list("list_highlights", &book), [moved]);
}

#[test]
fn bad_places_are_refused() {
    let setup = setup("bad-places");
    let book = setup.add(BookFormat::Epub, "Livro");
    let saved = setup.highlight(&book, place(2, 40, "trecho")).unwrap();
    let extra = json!({ "cfi": CFI, "x": 1 });
    for (field, value, expected) in [
        ("segment", json!(-1), "invalid_value"),
        ("offset", json!(4_294_967_296_i64), "invalid_value"),
        ("anchor", Value::Null, "invalid_anchor"),
        ("anchor", json!({ "cfi": "/6/4" }), "invalid_anchor"),
        ("anchor", extra, "invalid_anchor"),
        ("quote", json!("  "), "invalid_quote"),
        ("quote", json!("a".repeat(20_001)), "invalid_quote"),
        ("prefix", json!("a".repeat(33)), "invalid_quote"),
    ] {
        let mut bad = place(2, 40, "trecho");
        bad[field] = value;
        let created = setup.highlight(&book, bad.clone());
        assert_eq!(created, code(expected), "{field}");
        let body = json!({ "id": saved["id"], "place": bad });
        assert_eq!(setup.call("move_highlight", body), code(expected));
    }
    assert_eq!(setup.list("list_highlights", &book), [saved]);

    // An EPUB anchor in a PDF.
    let pdf = setup.add(BookFormat::Pdf, "PDF");
    let wrong = setup.highlight(&pdf, place(2, 40, "trecho"));
    assert_eq!(wrong, code("invalid_anchor"));
}

#[test]
fn bad_colors_and_long_notes_are_refused() {
    let setup = setup("bad-color");
    let book = setup.add(BookFormat::Epub, "Livro");
    let saved = setup.highlight(&book, place(2, 40, "trecho")).unwrap();
    let long = "a".repeat(10_001);
    for (color, note, expected) in [
        ("#ffff00", "", "invalid_color"),
        ("Blue", "", "invalid_color"),
        ("blue", long.as_str(), "note_too_long"),
    ] {
        let place = place(0, 0, "a");
        let body = json!({ "bookId": book, "place": place, "color": color, "note": note });
        assert_eq!(setup.call("create_highlight", body), code(expected));
    }
    let body = json!({ "id": saved["id"], "color": "red" });
    let colored = setup.call("set_highlight_color", body);
    assert_eq!(colored, code("invalid_color"));
    let body = json!({ "id": saved["id"], "note": long });
    let noted = setup.call("set_highlight_note", body);
    assert_eq!(noted, code("note_too_long"));
    assert_eq!(setup.list("list_highlights", &book), [saved]);
}

#[test]
fn the_whole_anchor_has_a_size_limit() {
    let setup = setup("anchor-size");
    let pdf = setup.add(BookFormat::Pdf, "PDF");
    // Each part is within its own limits.
    let anchor = |parts: u32| {
        let rect = json!({ "x": 0.123456789012, "y": 0.5, "w": 0.123456789012, "h": 0.02 });
        let rects = vec![rect; 200];
        let part = |page: u32| json!({ "page": page, "start": 0, "end": 9, "rects": rects });
        json!({ "parts": (0..parts).map(part).collect::<Vec<_>>() })
    };
    let highlight = |anchor: Value| {
        let mut place = place(0, 0, "trecho");
        place["anchor"] = anchor;
        setup.highlight(&pdf, place)
    };
    let (fits, too_big) = (anchor(4), anchor(7));
    assert!(fits.to_string().len() <= 64 * 1024);
    assert!(too_big.to_string().len() > 64 * 1024);
    assert!(highlight(fits).is_ok());
    assert_eq!(highlight(too_big), code("invalid_anchor"));
}

#[test]
fn a_deleted_highlight_is_gone() {
    let setup = setup("delete");
    let book = setup.add(BookFormat::Epub, "Livro");
    let gone = setup.highlight(&book, place(0, 0, "a")).unwrap();
    let kept = setup.highlight(&book, place(1, 0, "b")).unwrap();
    let body = json!({ "id": gone["id"] });
    let deleted = setup.call("delete_highlight", body.clone());
    assert_eq!(deleted, Ok(Value::Null));
    assert_eq!(setup.call("delete_highlight", body), code("not_found"));
    assert_eq!(setup.list("list_highlights", &book), [kept]);
}

#[test]
fn notes_are_created_edited_and_deleted() {
    let setup = setup("notes");
    let book = setup.add(BookFormat::Epub, "Livro");
    let created = setup.note(&book, note_place(2, 40), "Nota 📚").unwrap();
    let mut expected = json!({
        "id": created["id"], "segment": 2, "offset": 40, "anchor": { "cfi": CFI },
        "body": "Nota 📚", "source": "user", "chapter": null, "page": null,
        "createdAt": created["createdAt"], "updatedAt": created["createdAt"],
    });
    assert_eq!(created, expected);

    let whole = setup.note(&book, Value::Null, "Do livro").unwrap();
    for field in ["segment", "offset", "anchor"] {
        assert_eq!(whole[field], Value::Null, "{field}");
    }

    let body = json!({ "id": created["id"], "body": "Outra" });
    assert_eq!(setup.call("edit_note", body), Ok(Value::Null));
    let body = json!({ "id": whole["id"] });
    let deleted = setup.call("delete_note", body.clone());
    assert_eq!(deleted, Ok(Value::Null));
    assert_eq!(setup.call("delete_note", body), code("not_found"));

    let listed = setup.list("list_notes", &book);
    expected["body"] = json!("Outra");
    expected["updatedAt"] = listed[0]["updatedAt"].clone();
    assert_eq!(listed, [expected]);
}

#[test]
fn the_interface_cannot_sign_a_note_as_the_ai() {
    let setup = setup("note-source");
    let book = setup.add(BookFormat::Epub, "Livro");
    let body = json!({ "bookId": book, "body": "Nota", "source": "ai" });
    let created = setup.call("create_note", body).unwrap();
    assert_eq!(created["source"], "user");
}

#[test]
fn bad_notes_are_refused() {
    let setup = setup("bad-notes");
    let book = setup.add(BookFormat::Epub, "Livro");
    let saved = setup.note(&book, Value::Null, "Nota").unwrap();
    let long = "a".repeat(10_001);
    for (text, expected) in [(" \n", "note_empty"), (long.as_str(), "note_too_long")] {
        let created = setup.note(&book, Value::Null, text);
        assert_eq!(created, code(expected));
        let body = json!({ "id": saved["id"], "body": text });
        assert_eq!(setup.call("edit_note", body), code(expected));
    }
    let negative = setup.note(&book, note_place(-1, 0), "Nota");
    assert_eq!(negative, code("invalid_value"));
    let mut pdf_point = note_place(0, 0);
    pdf_point["anchor"] = json!({ "page": 0, "y": 0.5 });
    let wrong = setup.note(&book, pdf_point, "Nota");
    assert_eq!(wrong, code("invalid_anchor"));
    assert_eq!(setup.list("list_notes", &book), [saved]);
}

#[test]
fn a_removed_book_keeps_its_annotations_out_of_reach_until_it_comes_back() {
    let setup = setup("remove-keep");
    let id = setup.add(BookFormat::Epub, "Livro");
    let highlight = setup.highlight(&id, place(2, 40, "trecho")).unwrap();
    let note = setup.note(&id, note_place(2, 40), "Nota").unwrap();
    let body = json!({ "bookId": id, "keepNotes": true });
    setup.call("remove_book", body).unwrap();

    let commands = [
        book_commands(&id),
        highlight_commands(highlight["id"].as_str().unwrap()),
        note_commands(note["id"].as_str().unwrap()),
    ];
    for (cmd, body) in commands.concat() {
        assert_eq!(setup.call(cmd, body), code("not_found"), "{cmd}");
    }

    let again = new_book(BookFormat::Epub, "Livro");
    let added = setup.store().library.add_book(&again);
    assert_eq!(added.unwrap(), Added::Restored(id.clone()));
    assert_eq!(setup.list("list_highlights", &id), [highlight]);
    assert_eq!(setup.list("list_notes", &id), [note]);
}

#[test]
fn removing_a_book_with_its_annotations_leaves_nothing() {
    let setup = setup("remove-delete");
    let id = setup.add(BookFormat::Epub, "Livro");
    setup.highlight(&id, place(2, 40, "trecho")).unwrap();
    setup.note(&id, Value::Null, "Nota").unwrap();
    let body = json!({ "bookId": id, "keepNotes": false });
    setup.call("remove_book", body).unwrap();

    let path = setup.app.state::<Database>().dir().join("readyomu.db");
    let conn = rusqlite::Connection::open(path).unwrap();
    for table in ["highlights", "notes"] {
        let sql = format!("SELECT count(*) FROM {table}");
        let rows: u32 = conn.query_row(&sql, [], |row| row.get(0)).unwrap();
        assert_eq!(rows, 0, "{table}");
    }
}

/// Saved from the reader itself in Edge: these CFIs are foliate's and these rectangles
/// come from pdf.js, not written by hand.
#[test]
fn places_made_by_the_reader_are_accepted_and_come_back_the_same() {
    let setup = setup("reader-places");
    let cases: Vec<Value> =
        serde_json::from_str(include_str!("fixtures/reader-places.json")).unwrap();
    let epub = setup.add(BookFormat::Epub, "EPUB");
    let txt = setup.add(BookFormat::Txt, "TXT");
    let pdf = setup.add(BookFormat::Pdf, "PDF");
    for case in &cases {
        let book = match case["format"].as_str().unwrap() {
            "epub" => &epub,
            "txt" => &txt,
            "pdf" => &pdf,
            other => panic!("unknown format {other}"),
        };
        let (place, saved) = match case.get("place") {
            Some(place) => (place, setup.highlight(book, place.clone())),
            None => (
                &case["note"],
                setup.note(book, case["note"].clone(), "nota"),
            ),
        };
        let saved = saved.unwrap_or_else(|error| panic!("{place}: {error}"));
        for (field, value) in place.as_object().unwrap() {
            assert_eq!(&saved[field], value, "{place}");
        }
    }
}

/// Saves the text of a book: the length of each segment, and its table of contents.
fn save_text(store: &Store, book_id: &str, lengths: &[usize], toc: &[(u32, &str)]) {
    let segment = |length: &usize| Segment {
        text: "a".repeat(*length),
        ..Segment::default()
    };
    let segments: Vec<Segment> = lengths.iter().map(segment).collect();
    let entry = |(segment, title): &(u32, &str)| TocEntry {
        depth: 0,
        title: (*title).into(),
        segment: *segment,
        fragment: None,
    };
    let toc: Vec<TocEntry> = toc.iter().map(entry).collect();
    store.content.save(book_id, 1, &segments, &toc).unwrap();
}

fn chapter_and_page(item: &Value) -> (Value, Value) {
    (item["chapter"].clone(), item["page"].clone())
}

#[test]
fn highlights_and_notes_tell_their_chapter_and_page() {
    let setup = setup("chapter-page");
    let book = setup.add(BookFormat::Epub, "Livro");
    save_text(
        setup.store(),
        &book,
        &[3000, 100],
        &[(0, "Capítulo 1"), (1, "Capítulo 2")],
    );
    let created = setup.highlight(&book, place(0, 1600, "a")).unwrap();
    assert_eq!(chapter_and_page(&created), (json!("Capítulo 1"), json!(2)));
    setup.highlight(&book, place(1, 5000, "b")).unwrap();
    setup.note(&book, note_place(1, 0), "c").unwrap();
    setup.note(&book, Value::Null, "do livro todo").unwrap();

    let highlights = setup.list("list_highlights", &book);
    let places: Vec<_> = highlights.iter().map(chapter_and_page).collect();
    // The page is estimated by the size of the text, and never passes the last one.
    let expected = [
        (json!("Capítulo 1"), json!(2)),
        (json!("Capítulo 2"), json!(3)),
    ];
    assert_eq!(places, expected);
    let notes = setup.list("list_notes", &book);
    let places: Vec<_> = notes.iter().map(chapter_and_page).collect();
    let expected = [(Value::Null, Value::Null), (json!("Capítulo 2"), json!(3))];
    assert_eq!(places, expected);

    let mut moved = place(1, 0, "b");
    moved["anchor"] = json!({ "cfi": "epubcfi(/6/8!/4/2,/1:0,/1:9)" });
    let body = json!({ "id": created["id"], "place": moved });
    let moved = setup.call("move_highlight", body).unwrap();
    assert_eq!(chapter_and_page(&moved), (json!("Capítulo 2"), json!(3)));
}

#[test]
fn a_pdf_page_is_exact_even_without_text() {
    let setup = setup("pdf-page");
    let book = setup.add(BookFormat::Pdf, "PDF");
    let rects = json!([{ "x": 0.1, "y": 0.5, "w": 0.5, "h": 0.02 }]);
    let mut highlight = place(5, 900, "trecho");
    highlight["anchor"] = json!({ "parts": [{ "page": 5, "start": 3, "end": 9, "rects": rects }] });
    let created = setup.highlight(&book, highlight).unwrap();
    assert_eq!(chapter_and_page(&created), (Value::Null, json!(6)));

    save_text(setup.store(), &book, &[10; 7], &[(2, "Introdução")]);
    let point = json!({ "segment": 1, "offset": 500, "anchor": { "page": 1, "y": 0.5 } });
    let note = setup.note(&book, point, "nota").unwrap();
    assert_eq!(chapter_and_page(&note), (Value::Null, json!(2)));
    let listed = setup.list("list_highlights", &book);
    assert_eq!(
        chapter_and_page(&listed[0]),
        (json!("Introdução"), json!(6))
    );
}

#[test]
fn the_chapter_is_the_first_one_of_the_nearest_segment_before() {
    let setup = setup("chapter-rule");
    let book = setup.add(BookFormat::Epub, "Livro");
    let toc = [
        (1, "Parte I"),
        (1, "Capítulo 1"),
        (3, "  "),
        (4, "Capítulo 2"),
    ];
    save_text(setup.store(), &book, &[100; 6], &toc);
    for segment in [0, 1, 2, 3, 4, 5] {
        setup.highlight(&book, place(segment, 0, "x")).unwrap();
    }
    let listed = setup.list("list_highlights", &book);
    let chapters: Vec<_> = listed.iter().map(|item| item["chapter"].clone()).collect();
    // A blank title does not count.
    let expected = [
        Value::Null,
        json!("Parte I"),
        json!("Parte I"),
        json!("Parte I"),
    ];
    assert_eq!(chapters[..4], expected);
    assert_eq!(chapters[4..], [json!("Capítulo 2"), json!("Capítulo 2")]);
}

/// An EPUB of two chapters, `abcd😀 ef` and `Do livro.`, with printed pages 10, 11 and xii.
fn epub_with_pages() -> Vec<u8> {
    let list = r##"<nav epub:type="page-list"><ol>
        <li><a href="Text/chapter%201.xhtml#p10">10</a></li>
        <li><a href="Text/chapter%201.xhtml#p11">11</a></li>
        <li><a href="Text/ch2.xhtml">xii</a></li>
      </ol></nav>"##;
    let body = r#"<p>ab<span id="p10"/>cd😀<span id="p11"/> ef</p>"#;
    let nav = fixtures::NAV.replace("</body>", &format!("{list}</body>"));
    fixtures::Epub::valid()
        .file("OEBPS/nav.xhtml", nav)
        .file("OEBPS/Text/chapter 1.xhtml", fixtures::chapter(body))
        .bytes()
}

#[test]
fn the_printed_page_comes_with_a_highlight_and_a_note_of_a_book_that_has_them() {
    let setup = setup("printed-page");
    let book = setup.add(BookFormat::Epub, "Com páginas");
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("annotations-printed-page");
    let file = original_path(&library_dir(&dir), &book, BookFormat::Epub);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, epub_with_pages()).unwrap();

    let created = setup.highlight(&book, place(0, 8, "meio")).unwrap();
    let note = setup.note(&book, note_place(1, 3), "Fim").unwrap();
    assert_eq!(created["publisherPage"], "11");
    assert_eq!(note["publisherPage"], "xii");
    // Listing gives the same answer, and a point before the first page has none.
    let before = setup.highlight(&book, place(0, 1, "antes")).unwrap();
    assert!(before.get("publisherPage").is_none(), "{before}");
    let pages: Vec<_> = setup.list("list_highlights", &book);
    let pages: Vec<_> = pages
        .iter()
        .map(|one| one["publisherPage"].clone())
        .collect();
    assert_eq!(pages, [Value::Null, json!("11")]);
    assert_eq!(setup.list("list_notes", &book)[0]["publisherPage"], "xii");
}
