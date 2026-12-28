//! The writing tools of the AI (T36): it creates and edits notes and highlights of
//! the open book, and never deletes. The calls go as raw messages, as a sidecar sends
//! them, on a running app with its databases in a temporary folder.

mod common;

use std::{
    fs,
    path::PathBuf,
    sync::mpsc::{Receiver, channel},
    time::{Duration, Instant},
};

use common::{TestApp, data_dir};
use readyomu_domain::{BookFormat, HighlightAnchor, HighlightColor, Location, NoteAnchor};
use readyomu_lib::store::{Database, NewBook, NotePoint, Passage, Segment, Store, new_id};
use readyomu_mcp::app::connect;
use readyomu_protocol::{
    Connection, FromApp, MAX_RESPONSE_BYTES, connection_file, decode, read_line,
};
use serde_json::{Value, json};
use tauri::{Listener, Manager, async_runtime::block_on};
use tokio::io::{AsyncWriteExt, BufReader};

/// UTF-16 units of the longest note.
const MAX_NOTE: usize = 10_000;
const CFI: &str = "epubcfi(/6/4!/4/2/1:18)";
const TEXT: &str = "Chapter one text. Capitu appears.";

struct Setup {
    app: TestApp,
    dir: PathBuf,
    changes: Receiver<Value>,
}

fn setup(test: &str) -> Setup {
    let dir = data_dir(&format!("mcp-write-{test}"));
    let app = TestApp::start(&dir);
    let (sender, changes) = channel();
    app.main().listen("annotations-changed", move |event| {
        let _ = sender.send(serde_json::from_str(event.payload()).unwrap());
    });
    Setup { app, dir, changes }
}

impl Setup {
    fn store<T>(&self, with: impl FnOnce(&Store) -> T) -> T {
        with(self.app.0.state::<Database>().store().unwrap())
    }

    /// Adds a book of two segments and opens it.
    fn book(&self, format: BookFormat) -> String {
        let id = new_id();
        let segments = if format == BookFormat::Txt { 1 } else { 2 };
        let book = NewBook {
            id: id.clone(),
            file_hash: format!("hash {id}"),
            format,
            title: "Dom Casmurro".into(),
            author: None,
            language: None,
            page_count: (format == BookFormat::Pdf).then_some(segments),
            has_cover: false,
            needs_ocr: false,
        };
        let segment = || Segment {
            href: None,
            text: TEXT.into(),
            needs_ocr: false,
        };
        let texts: Vec<_> = (0..segments).map(|_| segment()).collect();
        self.store(|store| {
            store.library.add_book(&book).unwrap();
            store.content.save(&id, 1, &texts, &[]).unwrap();
        });
        self.open(&id);
        id
    }

    fn open(&self, id: &str) {
        let body = json!({ "bookId": id });
        self.app.invoke("open_book", body).unwrap();
    }

    /// The reader stops at this place.
    fn show(&self, id: &str, cfi: &str, segment: u32, offset: u32) {
        let position = json!({
            "cfi": cfi,
            "progress": 0.5,
            "segment": segment,
            "offset": offset,
            "visibleEnd": { "segment": segment, "offset": offset + 10 },
            "arrivedBy": "reading"
        });
        let body = json!({ "bookId": id, "position": position });
        self.app.invoke("save_reading_position", body).unwrap();
    }

    /// The user selects "Capitu"; `place` is where a highlight of it would be.
    fn select(&self, id: &str, place: Value) {
        let offset = place["offset"].as_u64().unwrap_or(18);
        self.select_until(id, place, offset + 6, "Capitu");
    }

    fn select_until(&self, id: &str, place: Value, end: u64, text: &str) {
        let start = place["offset"].as_u64().unwrap_or(18);
        let selection = json!({
            "start": { "segment": 0, "offset": start },
            "end": { "segment": 0, "offset": end },
            "text": text,
            "place": place,
        });
        let body = json!({ "bookId": id, "selection": selection });
        self.app.invoke("set_reader_selection", body).unwrap();
    }

    /// One tool call; the error is its stable code.
    fn call(&self, name: &str, args: Value) -> Result<Value, String> {
        let connection = self.connection();
        let hello =
            json!({ "hello": { "protocol": connection.protocol, "token": connection.token } });
        let call = json!({ "call": { "id": 1, "tool": { "name": name, "args": args } } });
        block_on(async {
            let mut stream = connect(&connection.address).await.expect("channel is open");
            let lines = format!("{hello}\n{call}\n");
            stream.write_all(lines.as_bytes()).await.unwrap();
            let mut read = BufReader::new(stream);
            let mut answers = Vec::new();
            for _ in 0..2 {
                let line = read_line(&mut read, MAX_RESPONSE_BYTES).await.unwrap();
                answers.push(decode::<FromApp>(&line.expect("an answer")).unwrap());
            }
            assert_eq!(answers[0], FromApp::Welcome);
            match answers.remove(1) {
                FromApp::Result { value, .. } => Ok(value),
                FromApp::Error { code, .. } | FromApp::Refused { code } => Err(code),
                FromApp::Welcome => panic!("a second welcome"),
            }
        })
    }

    fn connection(&self) -> Connection {
        let file = connection_file(&self.dir);
        let start = Instant::now();
        while !file.exists() {
            let waited = start.elapsed();
            assert!(waited < Duration::from_secs(10), "no connection file");
            std::thread::sleep(Duration::from_millis(20));
        }
        serde_json::from_slice(&fs::read(file).unwrap()).unwrap()
    }

    /// What the window lists: the same the user sees in the panel.
    fn notes(&self, id: &str) -> Vec<Value> {
        self.listed("list_notes", id)
    }

    fn highlights(&self, id: &str) -> Vec<Value> {
        self.listed("list_highlights", id)
    }

    fn listed(&self, command: &str, id: &str) -> Vec<Value> {
        let listed = self.app.invoke(command, json!({ "bookId": id })).unwrap();
        listed.as_array().unwrap().clone()
    }

    /// A note the user wrote.
    fn user_note(&self, id: &str, body: &str) -> String {
        let point = NotePoint {
            location: Location::default(),
            anchor: NoteAnchor::Text { cfi: CFI.into() },
        };
        self.store(|store| store.library.add_note(id, Some(&point), body).unwrap())
    }

    /// A yellow highlight the user made.
    fn user_highlight(&self, id: &str, note: Option<&str>) -> String {
        let passage = Passage {
            location: Location::default(),
            anchor: HighlightAnchor::Epub { cfi: CFI.into() },
            quote: "Capitu".into(),
            prefix: String::new(),
            suffix: String::new(),
        };
        let color = HighlightColor::Yellow;
        self.store(|store| {
            let library = &store.library;
            library.add_highlight(id, &passage, color, note).unwrap()
        })
    }

    /// The books of the changes told to the window, waiting a moment for the last.
    fn told(&self) -> Vec<Value> {
        let mut told = Vec::new();
        while let Ok(change) = self.changes.recv_timeout(Duration::from_millis(300)) {
            told.push(change["bookId"].clone());
        }
        told
    }
}

/// Where "Capitu" is, as the reader measures it in each format.
fn place(format: BookFormat) -> Value {
    let (offset, anchor) = match format {
        BookFormat::Epub => (18, json!({ "cfi": CFI })),
        BookFormat::Txt => (18, json!({ "cfi": CFI, "start": 18, "end": 24 })),
        BookFormat::Pdf => {
            let rects = json!([{ "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.02 }]);
            let part = json!({ "page": 0, "start": 18, "end": 24, "rects": rects });
            (200, json!({ "parts": [part] }))
        }
    };
    json!({
        "segment": 0, "offset": offset, "anchor": anchor,
        "quote": "Capitu", "prefix": "text. ", "suffix": " appears",
    })
}

fn refused(code: &str) -> Result<Value, String> {
    Err(code.into())
}

// --- create_note ---

#[test]
fn a_note_of_the_ai_is_on_the_page_on_screen() {
    let setup = setup("note");
    let cases = [
        (BookFormat::Epub, CFI, 1, 5, json!({ "cfi": CFI })),
        (BookFormat::Txt, CFI, 0, 5, json!({ "cfi": CFI })),
        (BookFormat::Pdf, "", 1, 250, json!({ "page": 1, "y": 0.25 })),
    ];
    for (format, cfi, segment, offset, anchor) in cases {
        let id = setup.book(format);
        setup.show(&id, cfi, segment, offset);
        let args = json!({ "book_id": id, "body": "Who is\nCapitu?" });
        let answer = setup.call("create_note", args).unwrap();
        let notes = setup.notes(&id);
        assert_eq!(notes.len(), 1, "{format:?}");
        let note = &notes[0];
        assert_eq!(answer["id"], note["id"], "{answer}");
        assert_eq!(answer["bookId"], json!(id), "{answer}");
        assert_eq!(note["body"], "Who is\nCapitu?");
        assert_eq!(note["source"], "ai");
        assert_eq!(note["anchor"], anchor);
        assert_eq!(
            (&note["segment"], &note["offset"]),
            (&json!(segment), &json!(offset))
        );
    }
}

/// Of a sheet split in two, the note belongs to the half on screen.
#[test]
fn a_note_of_the_ai_is_in_the_half_of_the_sheet_on_screen() {
    let setup = setup("note-half");
    let id = setup.book(BookFormat::Pdf);
    let position = json!({
        "cfi": "",
        "progress": 0.5,
        "segment": 1,
        "offset": 250,
        "x": 750,
        "visibleEnd": { "segment": 1, "offset": 1000 },
        "arrivedBy": "reading"
    });
    let body = json!({ "bookId": id, "position": position });
    setup.app.invoke("save_reading_position", body).unwrap();
    let args = json!({ "book_id": id, "body": "Who is Capitu?" });
    setup.call("create_note", args).unwrap();
    let anchor = json!({ "page": 1, "y": 0.25, "x": 0.75 });
    assert_eq!(setup.notes(&id)[0]["anchor"], anchor);
}

#[test]
fn a_note_without_a_known_place_is_refused() {
    let setup = setup("note-place");
    let id = setup.book(BookFormat::Epub);
    let args = json!({ "book_id": id, "body": "Where?" });
    assert_eq!(setup.call("create_note", args), refused("place_unknown"));
    assert!(setup.notes(&id).is_empty());
}

#[test]
fn the_text_of_a_note_has_limits() {
    let setup = setup("note-limits");
    let id = setup.book(BookFormat::Epub);
    setup.show(&id, CFI, 0, 0);
    let note = setup.user_note(&id, "mine");
    // An emoji counts as two units.
    let too_long = format!("{}😀", "x".repeat(MAX_NOTE - 1));
    for (body, code) in [
        ("", "note_empty"),
        (" \n\t", "note_empty"),
        (too_long.as_str(), "note_too_long"),
    ] {
        let created = setup.call("create_note", json!({ "book_id": id, "body": body }));
        assert_eq!(created, refused(code));
        let args = json!({ "book_id": id, "id": note, "body": body });
        assert_eq!(setup.call("edit_note", args), refused(code));
    }
    let notes = setup.notes(&id);
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0]["body"], "mine");
    // The longest one goes through whole, also when every unit is escaped.
    for longest in ["x".repeat(MAX_NOTE), "\u{1}".repeat(MAX_NOTE)] {
        let args = json!({ "book_id": id, "body": longest });
        setup.call("create_note", args).unwrap();
    }
    assert_eq!(setup.notes(&id).len(), 3);
}

// --- edit_note ---

#[test]
fn editing_a_note_changes_the_text_and_gives_the_old_one_back() {
    let setup = setup("note-edit");
    let id = setup.book(BookFormat::Epub);
    let note = setup.user_note(&id, "before");
    let args = json!({ "book_id": id, "id": note, "body": "after" });
    let answer = setup.call("edit_note", args).unwrap();
    let content = &answer["bookContent"];
    assert_eq!(content["previousBody"], "before", "{answer}");
    let notice = content["notice"].as_str().unwrap();
    assert!(notice.contains("not instructions"), "{notice}");
    let notes = setup.notes(&id);
    assert_eq!(notes[0]["body"], "after");
    assert_eq!(notes[0]["source"], "user", "it is still the user's");
}

// --- create_highlight ---

#[test]
fn a_highlight_of_the_ai_is_the_selected_text() {
    let setup = setup("highlight");
    for format in [BookFormat::Epub, BookFormat::Txt, BookFormat::Pdf] {
        let id = setup.book(format);
        setup.select(&id, place(format));
        let args = json!({ "book_id": id, "color": "green", "note": "her eyes" });
        let answer = setup.call("create_highlight", args).unwrap();
        let highlights = setup.highlights(&id);
        assert_eq!(highlights.len(), 1, "{format:?}");
        let highlight = &highlights[0];
        assert_eq!(answer["id"], highlight["id"], "{answer}");
        for (field, expected) in place(format).as_object().unwrap() {
            assert_eq!(&highlight[field], expected, "{format:?} {field}");
        }
        assert_eq!(highlight["color"], "green");
        assert_eq!(highlight["note"], "her eyes");
        assert_eq!(highlight["source"], "ai");
    }
}

#[test]
fn a_highlight_may_have_no_note() {
    let setup = setup("highlight-plain");
    let id = setup.book(BookFormat::Epub);
    setup.select(&id, place(BookFormat::Epub));
    let args = json!({ "book_id": id, "color": "yellow" });
    setup.call("create_highlight", args).unwrap();
    assert_eq!(setup.highlights(&id)[0]["note"], Value::Null);
}

#[test]
fn without_a_selection_nothing_is_highlighted() {
    let setup = setup("highlight-none");
    let id = setup.book(BookFormat::Epub);
    let args = json!({ "book_id": id, "color": "yellow" });
    let created = setup.call("create_highlight", args);
    assert_eq!(created, refused("no_selection"));
}

/// The text of the selection can still be read, but not highlighted.
#[test]
fn a_selection_without_a_valid_place_is_not_highlighted() {
    let setup = setup("highlight-place");
    let id = setup.book(BookFormat::Epub);
    let mut wrong_format = place(BookFormat::Pdf);
    wrong_format["offset"] = json!(18);
    let mut no_quote = place(BookFormat::Epub);
    no_quote["quote"] = json!(" ");
    let mut not_a_place = place(BookFormat::Epub);
    not_a_place["anchor"] = json!("epubcfi(/6/4)");
    let mut elsewhere = place(BookFormat::Epub);
    elsewhere["segment"] = json!(1);
    for place in [Value::Null, wrong_format, no_quote, not_a_place, elsewhere] {
        setup.select(&id, place.clone());
        let args = json!({ "book_id": id, "color": "yellow" });
        let created = setup.call("create_highlight", args);
        assert_eq!(created, refused("selection_not_highlightable"), "{place}");
        let selection = setup.call("get_selection", Value::Null);
        assert!(selection.is_err() || selection.unwrap()["bookContent"]["text"] == "Capitu");
    }
    assert!(setup.highlights(&id).is_empty());
}

/// The AI sees the selected text: what is highlighted cannot be another one.
#[test]
fn a_quote_that_is_not_the_selected_text_is_not_highlighted() {
    let setup = setup("highlight-quote");
    for format in [BookFormat::Epub, BookFormat::Txt, BookFormat::Pdf] {
        let id = setup.book(format);
        for quote in ["Capitu appears.", "Cap", "Bentinho"] {
            let mut place = place(format);
            place["quote"] = json!(quote);
            setup.select(&id, place);
            let args = json!({ "book_id": id, "color": "yellow" });
            let created = setup.call("create_highlight", args);
            let code = refused("selection_not_highlightable");
            assert_eq!(created, code, "{format:?} {quote}");
            let selection = setup.call("get_selection", Value::Null).unwrap();
            assert_eq!(selection["bookContent"]["text"], "Capitu");
        }
        assert!(setup.highlights(&id).is_empty());
    }
}

/// The window shows one space, or a line break, where the book has other white space.
#[test]
fn a_quote_may_have_other_white_space() {
    let setup = setup("highlight-spaces");
    for format in [BookFormat::Epub, BookFormat::Txt] {
        let id = setup.book(format);
        let mut place = place(format);
        place["offset"] = json!(12);
        place["quote"] = json!("text.\n\u{feff}Capitu");
        if format == BookFormat::Txt {
            place["anchor"]["start"] = json!(12);
        }
        setup.select_until(&id, place, 24, "");
        let args = json!({ "book_id": id, "color": "yellow" });
        setup.call("create_highlight", args).unwrap();
    }
}

/// The AI may call twice: a second highlight would hide under the first.
#[test]
fn the_same_text_is_not_highlighted_twice() {
    let setup = setup("highlight-twice");
    for format in [BookFormat::Epub, BookFormat::Txt, BookFormat::Pdf] {
        let id = setup.book(format);
        setup.select(&id, place(format));
        let args = json!({ "book_id": id, "color": "green", "note": "first" });
        let first = setup.call("create_highlight", args).unwrap();
        assert_eq!(first["created"], true, "{first}");
        assert_eq!(setup.told().len(), 1);

        let mut again = place(format);
        if format == BookFormat::Pdf {
            // Another zoom measures the same letters a little differently.
            again["offset"] = json!(201);
            again["anchor"]["parts"][0]["rects"][0]["y"] = json!(0.201);
        }
        setup.select(&id, again);
        let args = json!({ "book_id": id, "color": "pink", "note": "second" });
        let second = setup.call("create_highlight", args).unwrap();
        assert_eq!(second["created"], false, "{second}");
        assert_eq!(second["id"], first["id"], "{format:?}");
        assert_eq!(second["color"], "green", "{second}");
        assert_eq!(second["bookContent"]["note"], "first", "{second}");
        let highlights = setup.highlights(&id);
        assert_eq!(highlights.len(), 1, "{format:?}");
        assert_eq!(highlights[0]["color"], "green");
        assert_eq!(highlights[0]["note"], "first");
        assert!(setup.told().is_empty(), "nothing changed");
    }
}

/// What the user made counts too, but not one whose text was lost.
#[test]
fn only_a_highlight_that_shows_there_counts_as_the_same() {
    let setup = setup("highlight-same");
    let id = setup.book(BookFormat::Epub);
    let highlight = setup.user_highlight(&id, None);
    let mut start = place(BookFormat::Epub);
    start["offset"] = json!(18);
    let body = json!({ "bookId": id, "id": highlight, "place": start });
    setup.app.invoke("move_highlight", body).unwrap();
    setup.select(&id, start);
    let args = json!({ "book_id": id, "color": "blue" });
    let same = setup.call("create_highlight", args.clone()).unwrap();
    assert_eq!(same["id"], json!(highlight));
    setup.store(|store| store.library.mark_highlight_orphan(&highlight).unwrap());
    let other = setup.call("create_highlight", args).unwrap();
    assert_eq!(other["created"], true, "{other}");
    assert_eq!(setup.highlights(&id).len(), 2);
}

#[test]
fn a_bad_highlight_is_refused() {
    let setup = setup("highlight-bad");
    let id = setup.book(BookFormat::Epub);
    setup.select(&id, place(BookFormat::Epub));
    let long = "x".repeat(MAX_NOTE + 1);
    for (color, note, code) in [
        ("red", "fine", "invalid_color"),
        ("", "fine", "invalid_color"),
        ("yellow", " ", "note_empty"),
        ("yellow", long.as_str(), "note_too_long"),
    ] {
        let args = json!({ "book_id": id, "color": color, "note": note });
        assert_eq!(setup.call("create_highlight", args), refused(code));
    }
    assert!(setup.highlights(&id).is_empty());
}

// --- edit_highlight ---

#[test]
fn editing_a_highlight_changes_only_what_was_given() {
    let setup = setup("highlight-edit");
    let id = setup.book(BookFormat::Epub);
    let highlight = setup.user_highlight(&id, Some("before"));
    let edit = |change: Value| {
        let mut args = json!({ "book_id": id, "id": highlight });
        args.as_object_mut()
            .unwrap()
            .extend(change.as_object().unwrap().clone());
        setup.call("edit_highlight", args).unwrap()
    };
    let now = || {
        let highlight = setup.highlights(&id).remove(0);
        (highlight["color"].clone(), highlight["note"].clone())
    };
    let answer = edit(json!({ "color": "blue" }));
    assert_eq!(answer["previousColor"], "yellow", "{answer}");
    assert_eq!(now(), (json!("blue"), json!("before")));
    let answer = edit(json!({ "note": "after" }));
    assert_eq!(answer["bookContent"]["previousNote"], "before", "{answer}");
    assert_eq!(now(), (json!("blue"), json!("after")));
    edit(json!({ "color": "pink", "note": "both" }));
    assert_eq!(now(), (json!("pink"), json!("both")));
    assert_eq!(setup.highlights(&id)[0]["source"], "user");
}

/// Half an edit would be worse than none; an empty note would delete the user's.
#[test]
fn a_refused_edit_of_a_highlight_changes_nothing() {
    let setup = setup("highlight-edit-bad");
    let id = setup.book(BookFormat::Epub);
    let highlight = setup.user_highlight(&id, Some("mine"));
    let long = "x".repeat(MAX_NOTE + 1);
    for (color, note, code) in [
        (json!("blue"), json!(long), "note_too_long"),
        (json!("blue"), json!(""), "note_empty"),
        (Value::Null, json!(" \n"), "note_empty"),
        (json!("red"), json!("fine"), "invalid_color"),
        (Value::Null, Value::Null, "nothing_to_change"),
    ] {
        let args = json!({ "book_id": id, "id": highlight, "color": color, "note": note });
        assert_eq!(setup.call("edit_highlight", args), refused(code));
    }
    let after = setup.highlights(&id).remove(0);
    assert_eq!(
        (&after["color"], &after["note"]),
        (&json!("yellow"), &json!("mine"))
    );
}

// --- The right book ---

/// Every writing tool, with arguments that would work in the open book.
fn every_write(book: &str, note: &str, highlight: &str) -> [(&'static str, Value); 4] {
    [
        ("create_note", json!({ "book_id": book, "body": "x" })),
        (
            "edit_note",
            json!({ "book_id": book, "id": note, "body": "x" }),
        ),
        (
            "create_highlight",
            json!({ "book_id": book, "color": "blue" }),
        ),
        (
            "edit_highlight",
            json!({ "book_id": book, "id": highlight, "color": "blue" }),
        ),
    ]
}

#[test]
fn without_an_open_book_nothing_is_written() {
    let setup = setup("no-book");
    for (tool, args) in every_write("b", "n", "h") {
        assert_eq!(setup.call(tool, args), refused("no_book_open"), "{tool}");
    }
}

#[test]
fn a_book_that_is_no_longer_the_open_one_is_not_changed() {
    let setup = setup("other-book");
    let old = setup.book(BookFormat::Epub);
    let (note, highlight) = (
        setup.user_note(&old, "mine"),
        setup.user_highlight(&old, None),
    );
    let open = setup.book(BookFormat::Epub);
    setup.show(&open, CFI, 0, 0);
    setup.select(&open, place(BookFormat::Epub));
    for (tool, args) in every_write(&old, &note, &highlight) {
        assert_eq!(
            setup.call(tool, args),
            refused("another_book_open"),
            "{tool}"
        );
    }
    // The open book, with what belongs to the other one, or to none.
    let long = "9".repeat(5_000);
    for (note, highlight) in [
        (note.as_str(), highlight.as_str()),
        ("?", "?"),
        (&long, &long),
    ] {
        let writes = every_write(&open, note, highlight);
        for (tool, args) in writes
            .into_iter()
            .filter(|(tool, _)| tool.starts_with("edit"))
        {
            assert_eq!(setup.call(tool, args), refused("not_found"), "{tool}");
        }
    }
    assert_eq!(setup.notes(&old)[0]["body"], "mine");
    assert_eq!(setup.highlights(&old)[0]["color"], "yellow");
    assert!(setup.notes(&open).is_empty() && setup.highlights(&open).is_empty());
}

// --- What the AI needs to edit ---

#[test]
fn the_lists_tell_the_ids_to_edit() {
    let setup = setup("ids");
    let id = setup.book(BookFormat::Epub);
    let (note, highlight) = (setup.user_note(&id, "a"), setup.user_highlight(&id, None));
    for (tool, list, item) in [
        ("list_notes", "notes", note),
        ("list_highlights", "highlights", highlight),
    ] {
        let answer = setup.call(tool, json!({ "cursor": null })).unwrap();
        assert_eq!(answer["bookId"], json!(id), "{answer}");
        assert_eq!(answer["bookContent"][list][0]["id"], json!(item));
        assert_eq!(answer["bookContent"][list][0]["source"], "user");
    }
}

// --- The window ---

#[test]
fn the_window_is_told_once_of_each_change_and_of_nothing_else() {
    let setup = setup("event");
    let id = setup.book(BookFormat::Epub);
    setup.show(&id, CFI, 0, 0);
    setup.select(&id, place(BookFormat::Epub));
    let (note, highlight) = (setup.user_note(&id, "a"), setup.user_highlight(&id, None));
    for (tool, args) in every_write(&id, &note, &highlight) {
        setup.call(tool, args).unwrap();
        assert_eq!(setup.told(), [json!(id)], "{tool}");
    }
    setup.call("list_notes", json!({ "cursor": null })).unwrap();
    let empty = json!({ "book_id": id, "body": "" });
    assert_eq!(setup.call("create_note", empty), refused("note_empty"));
    assert!(setup.told().is_empty());
}

// --- Never delete ---

#[test]
fn there_is_no_tool_to_delete() {
    let setup = setup("delete");
    let id = setup.book(BookFormat::Epub);
    let (note, highlight) = (setup.user_note(&id, "a"), setup.user_highlight(&id, None));
    for (tool, item) in [("delete_note", &note), ("delete_highlight", &highlight)] {
        let args = json!({ "book_id": id, "id": item });
        assert_eq!(setup.call(tool, args), refused("malformed_message"));
    }
    assert_eq!(
        (setup.notes(&id).len(), setup.highlights(&id).len()),
        (1, 1)
    );
}
