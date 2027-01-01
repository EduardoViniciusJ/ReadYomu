//! What the AI is told about text read by OCR (T49): which pages of an answer were scanned,
//! and that their words may be wrong. Asked as a sidecar does, on a running app.

mod common;

use std::{
    sync::mpsc::{Receiver, channel},
    thread,
    time::Duration,
};

use common::{TestApp, bridge, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Database, NewBook, Segment, TocEntry, new_id};
use readyomu_protocol::Connection;
use serde_json::{Value, json};
use tauri::{Listener, Manager};

/// Characters that fill more than half of one answer: two pages do not fit in it.
const LONG: usize = 12_000;

/// A page of the book under test.
#[derive(Clone, Copy)]
enum Page<'a> {
    /// With text in the file.
    Typed(&'a str),
    /// A picture, with what the OCR read in it; empty while it was not read.
    Scanned(&'a str),
}

use Page::{Scanned, Typed};

struct Setup {
    app: TestApp,
    connection: Connection,
    /// The passages the window was asked to find.
    asked: Receiver<Value>,
}

fn setup(test: &str) -> Setup {
    let dir = data_dir(&format!("mcp-scanned-{test}"));
    let app = TestApp::start(&dir);
    let connection = bridge::connection(&dir);
    let (sender, asked) = channel();
    app.main().listen("passage-wanted", move |event| {
        let _ = sender.send(serde_json::from_str(event.payload()).unwrap());
    });
    Setup {
        app,
        connection,
        asked,
    }
}

impl Setup {
    /// Adds a PDF of one chapter with these pages and opens it, all of it on screen.
    fn pdf(&self, pages: &[Page]) -> String {
        let id = new_id();
        let scanned = |page: &Page| matches!(page, Scanned(_));
        let book = NewBook {
            id: id.clone(),
            file_hash: format!("hash {id}"),
            format: BookFormat::Pdf,
            title: "Dom Casmurro".into(),
            author: None,
            language: None,
            page_count: Some(pages.len() as u32),
            has_cover: false,
            needs_ocr: pages.iter().any(scanned),
        };
        let segment = |page: &Page| Segment {
            href: None,
            text: match page {
                Typed(text) => (*text).into(),
                Scanned(_) => String::new(),
            },
            needs_ocr: scanned(page),
        };
        let segments: Vec<_> = pages.iter().map(segment).collect();
        let toc = [TocEntry {
            depth: 0,
            title: "One".into(),
            segment: 0,
            fragment: None,
        }];
        let database = self.app.0.state::<Database>();
        let store = database.store().unwrap();
        store.library.add_book(&book).unwrap();
        store.content.save(&id, 1, &segments, &toc).unwrap();
        for (number, page) in (0..).zip(pages) {
            if let Scanned(text) = page {
                store.content.set_scanned_text(&id, number, text).unwrap();
            }
        }
        let body = json!({ "bookId": id });
        self.app.invoke("open_book", body).unwrap();
        // Page by page, as who reads: only that is a session.
        (0..pages.len()).for_each(|page| self.show(&id, page, page));
        self.show(&id, 0, pages.len() - 1);
        id
    }

    /// The reader shows the pages `first..=last`, counted from 0.
    fn show(&self, id: &str, first: usize, last: usize) {
        let position = json!({
            "cfi": "",
            "progress": 0.5,
            "segment": first,
            "offset": 0,
            "visibleEnd": { "segment": last, "offset": 1000 },
            "arrivedBy": "reading"
        });
        let body = json!({ "bookId": id, "position": position });
        self.app.invoke("save_reading_position", body).unwrap();
    }

    fn select(&self, id: &str, first: usize, last: usize, text: &str) {
        let selection = json!({
            "start": { "segment": first, "offset": 0 },
            "end": { "segment": last, "offset": 900 },
            "text": text
        });
        let body = json!({ "bookId": id, "selection": selection });
        self.app.invoke("set_reader_selection", body).unwrap();
    }

    fn call(&self, name: &str, args: Value) -> Value {
        bridge::call(&self.connection, name, args).unwrap()
    }

    fn page(&self) -> Value {
        self.call("read_current_page", json!({}))
    }

    fn chapter(&self, cursor: Option<u64>) -> Value {
        let args = json!({ "chapter": 1, "cursor": cursor });
        self.call("read_chapter", args)
    }

    fn search(&self, query: &str) -> Value {
        self.call("search_book", json!({ "query": query }))
    }
}

/// The scanned pages the answer tells, as numbered in the PDF; `None` if it tells nothing.
fn told(answer: &Value) -> Option<Vec<u64>> {
    let told = answer.get("scannedPages")?;
    let notice = told["notice"].as_str().expect("the notice");
    assert!(notice.contains("OCR") && notice.contains("may be wrong"));
    let pages = told["pages"].as_array().expect("the pages").iter();
    Some(pages.map(|page| page.as_u64().unwrap()).collect())
}

const MIXED: [Page; 4] = [
    Typed("Capitu came in."),
    Scanned("Capitu lau9hed."),
    Typed("Bento waited."),
    Scanned("Bento le1t."),
];

#[test]
fn text_read_by_ocr_says_so_once() {
    let setup = setup("scanned");
    let id = setup.pdf(&[Scanned("Capitu lau9hed."), Scanned("Capitu le1t.")]);
    setup.select(&id, 0, 0, "lau9hed");
    let selection = setup.call("get_selection", Value::Null);
    let session = setup.call("read_last_session", json!({}));
    assert_eq!(told(&setup.page()), Some(vec![1, 2]));
    assert_eq!(told(&setup.chapter(None)), Some(vec![1, 2]));
    assert_eq!(told(&setup.search("capitu")), Some(vec![1, 2]));
    assert_eq!(told(&selection), Some(vec![1]));
    assert_eq!(told(&session), Some(vec![1, 2]), "{session}");
    let page = setup.page().to_string();
    assert_eq!(page.matches("may be wrong").count(), 1, "{page}");
}

#[test]
fn a_book_without_ocr_gets_nothing_more() {
    let setup = setup("typed");
    let id = setup.pdf(&[Typed("Capitu came in."), Typed("Capitu left.")]);
    setup.select(&id, 0, 1, "came in.");
    let answers = [
        setup.page(),
        setup.chapter(None),
        setup.search("capitu"),
        setup.call("get_selection", Value::Null),
        setup.call("read_last_session", json!({})),
    ];
    for answer in answers {
        assert!(!answer.to_string().contains("scanned"), "{answer}");
    }
}

#[test]
fn in_a_mixed_book_only_the_scanned_pages_are_told() {
    let setup = setup("mixed");
    let id = setup.pdf(&MIXED);
    assert_eq!(told(&setup.chapter(None)), Some(vec![2, 4]));
    setup.show(&id, 1, 2);
    assert_eq!(told(&setup.page()), Some(vec![2]));
    setup.show(&id, 2, 2);
    assert_eq!(told(&setup.page()), None);
    setup.select(&id, 2, 3, "waited. Bento");
    let selection = setup.call("get_selection", Value::Null);
    assert_eq!(told(&selection), Some(vec![4]));
    setup.select(&id, 0, 0, "came in.");
    let selection = setup.call("get_selection", Value::Null);
    assert_eq!(told(&selection), None);
}

#[test]
fn a_search_tells_the_scanned_pages_of_its_hits() {
    let setup = setup("search");
    setup.pdf(&MIXED);
    let answer = setup.search("capitu");
    let hits = answer["bookContent"]["hits"].as_array().unwrap();
    assert_eq!(hits.len(), 2, "one of each kind");
    assert_eq!(told(&answer), Some(vec![2]));
    assert_eq!(told(&setup.search("came in")), None);
}

/// Accents take two bytes and count as one character of the cursor.
#[test]
fn each_piece_of_a_long_text_tells_only_its_own_pages() {
    let setup = setup("pieces");
    let long = "é".repeat(LONG);
    let pages = [Typed(&long), Typed(&long), Scanned("le1t"), Typed(&long)];
    setup.pdf(&pages);
    let first = setup.chapter(None);
    let second = setup.chapter(first["next"].as_u64());
    assert!(!first["next"].is_null() && !second.to_string().is_empty());
    assert_eq!(told(&first), None);
    assert_eq!(told(&second), Some(vec![3]));
}

#[test]
fn a_page_still_without_text_is_not_told() {
    let setup = setup("unread");
    setup.pdf(&[Typed("Capitu came in."), Scanned("")]);
    assert_eq!(told(&setup.page()), None);
    assert_eq!(told(&setup.chapter(None)), None);
}

#[test]
fn the_places_of_a_repeated_text_tell_the_scanned_ones() {
    let setup = setup("repeated");
    let id = setup.pdf(&MIXED);
    let args = |text: &str| json!({ "book_id": id, "text": text });
    let answer = setup.call("highlight_passage", args("Capitu"));
    assert_eq!(answer["reason"], "repeated");
    assert_eq!(told(&answer), Some(vec![2]));
}

// --- Highlights, notes and the canvas ---

/// A highlight over these pages, counted from 0, as the window tells its place.
fn over(pages: &[u32], quote: &str) -> Value {
    let part = |page: &u32| {
        json!({ "page": page, "start": 0, "end": 6,
            "rects": [{ "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.02 }] })
    };
    let parts: Vec<Value> = pages.iter().map(part).collect();
    json!({
        "segment": pages[0], "offset": 200, "anchor": { "parts": parts },
        "quote": quote, "prefix": "", "suffix": "",
    })
}

fn card(change: &[(&str, &Value)]) -> Value {
    let mut card = json!({
        "id": new_id(), "kind": "text", "highlightId": null, "noteId": null, "groupId": null,
        "x": 0.0, "y": 0.0, "w": 260.0, "h": 120.0, "body": "", "color": null,
    });
    for (field, value) in change {
        card[field] = (*value).clone();
    }
    card
}

impl Setup {
    /// The user highlights these pages; gives its id.
    fn highlight(&self, id: &str, place: Value, note: Option<&str>) -> Value {
        let body = json!({ "bookId": id, "place": place, "color": "green", "note": note });
        self.app.invoke("create_highlight", body).unwrap()["id"].clone()
    }

    /// The user writes a note on the page `page`; gives its id.
    fn note(&self, id: &str, page: u32) -> Value {
        let place = json!({ "segment": page, "offset": 200, "anchor": { "page": page, "y": 0.2 } });
        let body = json!({ "bookId": id, "place": place, "body": "Mine" });
        self.app.invoke("create_note", body).unwrap()["id"].clone()
    }

    fn save(&self, id: &str, nodes: &[Value]) {
        let changes = json!({
            "nodes": nodes, "edges": [], "removedNodes": [], "removedEdges": [],
        });
        let body = json!({ "bookId": id, "changes": changes });
        self.app.invoke("save_canvas", body).unwrap();
    }

    fn list(&self, name: &str) -> Value {
        self.call(name, json!({}))
    }

    /// The call of a tool that asks the window for a passage of one page, and finds it.
    fn call_placed(&self, name: &'static str, args: Value) -> Value {
        let connection = self.connection.clone();
        let calling = thread::spawn(move || bridge::call(&connection, name, args));
        let asked = self.asked.recv_timeout(Duration::from_secs(5));
        let asked = asked.expect("the window is asked");
        let part = &asked["parts"][0];
        let page = part["segment"].as_u64().unwrap() as u32;
        let mut place = over(&[page], part["text"].as_str().unwrap());
        for unit in ["start", "end"] {
            place["anchor"]["parts"][0][unit] = part[unit].clone();
        }
        let body = json!({ "requestId": asked["requestId"], "place": place });
        self.app.invoke("place_passage", body).unwrap();
        calling.join().expect("the call ends").unwrap()
    }
}

#[test]
fn the_list_of_highlights_tells_the_scanned_pages_they_quote() {
    let setup = setup("highlights");
    let id = setup.pdf(&MIXED);
    setup.highlight(&id, over(&[0], "Capitu"), None);
    assert_eq!(told(&setup.list("list_highlights")), None);
    // It starts on a typed page and goes on to a scanned one.
    setup.highlight(&id, over(&[2, 3], "waited. Bento"), None);
    assert_eq!(told(&setup.list("list_highlights")), Some(vec![4]));
}

#[test]
fn each_part_of_a_long_list_tells_only_its_own_pages() {
    let setup = setup("highlights-long");
    let id = setup.pdf(&MIXED);
    let quote = "a".repeat(LONG);
    setup.highlight(&id, over(&[0], &quote), None);
    setup.highlight(&id, over(&[1], &quote), None);
    let first = setup.list("list_highlights");
    let next = json!({ "cursor": first["next"] });
    assert!(!first["next"].is_null());
    assert_eq!(told(&first), None);
    let second = setup.call("list_highlights", next);
    assert_eq!(told(&second), Some(vec![2]));
}

/// A note on a scanned page is the user's own text: only a quote is of the book.
#[test]
fn the_list_of_notes_tells_only_the_pages_quoted() {
    let setup = setup("notes");
    let id = setup.pdf(&MIXED);
    setup.note(&id, 1);
    setup.highlight(&id, over(&[0], "Capitu"), Some("Mine"));
    assert_eq!(told(&setup.list("list_notes")), None);
    setup.highlight(&id, over(&[3], "Bento"), Some("Mine"));
    assert_eq!(told(&setup.list("list_notes")), Some(vec![4]));
}

/// Neither a note nor a text of the board quotes the book, wherever it leads.
#[test]
fn the_canvas_tells_only_the_pages_its_cards_quote() {
    let setup = setup("canvas");
    let id = setup.pdf(&MIXED);
    let note = setup.note(&id, 1);
    let typed = setup.highlight(&id, over(&[0], "Capitu"), None);
    let scanned = setup.highlight(&id, over(&[3], "Bento"), None);
    let text = json!("Mine");
    setup.save(
        &id,
        &[
            card(&[("body", &text)]),
            card(&[("kind", &json!("note")), ("noteId", &note)]),
            card(&[("kind", &json!("highlight")), ("highlightId", &typed)]),
        ],
    );
    let args = json!({ "book_id": id, "text": "An idea", "quote": "lau9hed" });
    let made = setup.call_placed("create_canvas_card", args);
    assert_eq!(told(&made), Some(vec![2]), "the answer quotes the page");
    assert_eq!(told(&setup.list("read_canvas")), None);
    let shown = card(&[("kind", &json!("highlight")), ("highlightId", &scanned)]);
    setup.save(&id, &[shown]);
    assert_eq!(told(&setup.list("read_canvas")), Some(vec![4]));
}

#[test]
fn a_new_highlight_tells_the_scanned_page_it_quotes() {
    let setup = setup("created");
    let id = setup.pdf(&MIXED);
    for (text, page, pages) in [("lau9hed", 1, Some(vec![2])), ("came in", 0, None)] {
        let args = json!({ "book_id": id, "text": text });
        let made = setup.call_placed("highlight_passage", args);
        assert_eq!(made["created"], true, "{made}");
        assert_eq!(told(&made), pages, "{text}");
        let selection = json!({
            "start": { "segment": page, "offset": 200 },
            "end": { "segment": page, "offset": 220 },
            "text": "Selected", "place": over(&[page], "Selected"),
        });
        let body = json!({ "bookId": id, "selection": selection });
        setup.app.invoke("set_reader_selection", body).unwrap();
        let args = json!({ "book_id": id, "color": "blue" });
        let made = setup.call("create_highlight", args);
        assert_eq!(made["created"], true, "{made}");
        assert_eq!(told(&made), pages, "{text}");
    }
}
