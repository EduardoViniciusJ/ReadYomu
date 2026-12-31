//! The AI on the canvas of the open book (T40): it reads the board, writes cards that lead
//! to a passage and links them. What the user did stays as it is. A thread answers in the
//! place of the window.

mod common;

use std::{
    path::PathBuf,
    sync::mpsc::{Receiver, channel},
    thread,
    time::{Duration, Instant},
};

use common::{TestApp, bridge, data_dir};
use readyomu_domain::{BookFormat, NoteSource};
use readyomu_lib::store::{Database, NewBook, Segment, Store, TocEntry, new_id};
use readyomu_protocol::Connection;
use serde_json::{Value, json};
use tauri::{Listener, Manager};

const CFI: &str = "epubcfi(/6/4!/4/2,/1:0,/1:9)";
const ONE: &str = "Chapter One\n\nIt was a cold night. Capitu came in.";
const TWO: &str = "Chapter Two\n\nCapitu came in. She laughed.";
const FORMATS: [BookFormat; 3] = [BookFormat::Epub, BookFormat::Txt, BookFormat::Pdf];
/// Longer than the app waits for the window.
const WAIT: Duration = Duration::from_secs(14);

struct Setup {
    app: TestApp,
    dir: PathBuf,
    connection: Connection,
    /// The books whose canvas changed.
    changes: Receiver<Value>,
    annotations: Receiver<Value>,
    asked: Receiver<Value>,
}

fn setup(test: &str) -> Setup {
    let dir = data_dir(&format!("mcp-canvas-{test}"));
    let app = TestApp::start(&dir);
    let connection = bridge::connection(&dir);
    Setup {
        changes: events(&app, "canvas-changed"),
        annotations: events(&app, "annotations-changed"),
        asked: events(&app, "passage-wanted"),
        app,
        dir,
        connection,
    }
}

fn events(app: &TestApp, name: &str) -> Receiver<Value> {
    let (sender, receiver) = channel();
    app.main().listen(name, move |event| {
        let _ = sender.send(serde_json::from_str(event.payload()).unwrap());
    });
    receiver
}

/// `base` with the fields of `change` in place of its own.
fn with(base: &Value, change: Value) -> Value {
    let mut changed = base.clone();
    for (key, value) in change.as_object().unwrap() {
        changed[key] = value.clone();
    }
    changed
}

fn refused(code: &str) -> Result<Value, String> {
    Err(code.into())
}

/// A card of the user, as the window saves it.
fn card(change: Value) -> Value {
    let base = json!({
        "id": new_id(), "kind": "text", "highlightId": null, "noteId": null, "groupId": null,
        "x": 10.5, "y": -20.0, "w": 260.0, "h": 120.0, "body": "Meu", "color": null,
    });
    with(&base, change)
}

/// Where the window finds what it was asked, in each format.
fn place(format: BookFormat, asked: &Value) -> Value {
    let part = &asked["parts"][0];
    let (offset, anchor) = match format {
        BookFormat::Epub => (part["start"].clone(), json!({ "cfi": CFI })),
        BookFormat::Txt => {
            let anchor = json!({ "cfi": CFI, "start": part["start"], "end": part["end"] });
            (part["start"].clone(), anchor)
        }
        BookFormat::Pdf => {
            let rects = json!([{ "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.02 }]);
            let part = json!({ "page": part["segment"], "start": part["start"],
                "end": part["end"], "rects": rects });
            (json!(200), json!({ "parts": [part] }))
        }
    };
    json!({
        "segment": part["segment"], "offset": offset, "anchor": anchor,
        "quote": part["text"], "prefix": asked["prefix"], "suffix": asked["suffix"],
    })
}

impl Setup {
    fn store(&self) -> &Store {
        self.app.0.state::<Database>().inner().store().unwrap()
    }

    /// A book of two chapters (a TXT is one segment), open in the reader.
    fn book(&self, format: BookFormat) -> String {
        let id = new_id();
        let texts = match format {
            BookFormat::Txt => vec![[ONE, TWO].join("\n")],
            _ => vec![ONE.to_owned(), TWO.to_owned()],
        };
        let book = NewBook {
            id: id.clone(),
            file_hash: format!("hash {id}"),
            format,
            title: "Dom Casmurro".into(),
            author: None,
            language: None,
            page_count: (format == BookFormat::Pdf).then_some(2),
            has_cover: false,
            needs_ocr: false,
        };
        let toc: Vec<_> = (0..texts.len() as u32)
            .map(|segment| TocEntry {
                depth: 0,
                title: format!("Chapter {}", segment + 1),
                segment,
                fragment: None,
            })
            .collect();
        let segments: Vec<_> = texts
            .into_iter()
            .map(|text| Segment {
                text,
                ..Segment::default()
            })
            .collect();
        let store = self.store();
        store.library.add_book(&book).unwrap();
        store.content.save(&id, 1, &segments, &toc).unwrap();
        self.open(&id);
        id
    }

    fn open(&self, id: &str) {
        let body = json!({ "bookId": id });
        self.app.invoke("open_book", body).unwrap();
    }

    fn save(&self, id: &str, changes: Value) {
        let none = json!({ "nodes": [], "edges": [], "removedNodes": [], "removedEdges": [] });
        let body = json!({ "bookId": id, "changes": with(&none, changes) });
        self.app.invoke("save_canvas", body).unwrap();
    }

    fn canvas(&self, id: &str) -> Value {
        let body = json!({ "bookId": id });
        self.app.invoke("get_canvas", body).unwrap()
    }

    fn call(&self, name: &str, args: Value) -> Result<Value, String> {
        bridge::call(&self.connection, name, args)
    }

    /// `create_canvas_card` with every argument, as the sidecar sends them. The window
    /// does not take part.
    fn create(&self, id: &str, args: Value) -> Result<Value, String> {
        self.call("create_canvas_card", all(id, args))
    }

    /// The same, doing `meanwhile` when the window is asked; what it gives is the place.
    fn create_while(
        &self,
        id: &str,
        args: Value,
        meanwhile: impl FnOnce(&Value) -> Value,
    ) -> Result<Value, String> {
        let (connection, args) = (self.connection.clone(), all(id, args));
        let calling = thread::spawn(move || bridge::call(&connection, "create_canvas_card", args));
        let start = Instant::now();
        // An answer without asking the window ends the wait too.
        let asked = loop {
            let asked = self.asked.recv_timeout(Duration::from_millis(50));
            if asked.is_ok() || calling.is_finished() || start.elapsed() > WAIT {
                break asked.ok();
            }
        };
        if let Some(asked) = asked {
            let body = json!({ "requestId": asked["requestId"], "place": meanwhile(&asked) });
            let _ = self.app.invoke("place_passage", body);
        }
        calling.join().expect("the call ends")
    }

    /// The same, with a window that finds the passage.
    fn create_placed(&self, format: BookFormat, id: &str, args: Value) -> Result<Value, String> {
        self.create_while(id, args, |asked| place(format, asked))
    }

    /// The id of a new card without a passage.
    fn made(&self, id: &str, args: Value) -> String {
        let made = self.create(id, args).unwrap();
        assert_eq!(made["created"], true, "{made}");
        made["id"].as_str().unwrap().to_owned()
    }

    fn link(&self, id: &str, from: &Value, to: &Value, label: Value) -> Result<Value, String> {
        let args = json!({ "book_id": id, "from": from, "to": to, "label": label });
        self.call("link_canvas_cards", args)
    }

    fn read(&self, cursor: Value) -> Value {
        self.call("read_canvas", json!({ "cursor": cursor }))
            .unwrap()
    }

    /// The window heard of one change of the canvas of the book, and of nothing else.
    fn assert_told_once(&self, id: &str) {
        let told = self.changes.recv_timeout(Duration::from_secs(1));
        assert_eq!(told.expect("told"), json!({ "bookId": id }));
        self.assert_not_told();
    }

    fn assert_not_told(&self) {
        let moment = Duration::from_millis(100);
        assert!(self.changes.recv_timeout(moment).is_err(), "told");
        assert!(self.annotations.try_recv().is_err(), "of the notes");
    }

    /// The board is as it was, and neither the window nor the reader heard anything.
    fn assert_untouched(&self, id: &str, before: &Value) {
        assert_eq!(&self.canvas(id), before);
        self.assert_not_told();
        assert!(self.asked.try_recv().is_err(), "asked");
    }
}

fn all(id: &str, args: Value) -> Value {
    let none = json!({
        "book_id": id, "text": "Uma ideia", "quote": null, "chapter": null, "page": null,
        "occurrence": null, "from": null, "label": null,
    });
    with(&none, args)
}

fn overlap(a: &Value, b: &Value) -> bool {
    let of = |rect: &Value, field: &str| rect[field].as_f64().unwrap();
    let across = |place, size| {
        of(a, place) < of(b, place) + of(b, size) && of(b, place) < of(a, place) + of(a, size)
    };
    across("x", "w") && across("y", "h")
}

// --- create_canvas_card ---

#[test]
fn a_card_has_the_text_of_the_ai_and_leads_to_the_passage() {
    let setup = setup("create");
    for format in FORMATS {
        let id = setup.book(format);
        let args = json!({ "text": "Ela riu.", "quote": "she  LAUGHED" });
        let made = setup.create_placed(format, &id, args);
        let made = made.unwrap_or_else(|code| panic!("{format:?}: {code}"));
        let canvas = setup.canvas(&id);
        let card = &canvas["nodes"][0];
        assert_eq!(
            (
                &made["bookId"],
                &made["id"],
                &made["created"],
                &made["placed"]
            ),
            (&json!(id), &card["id"], &json!(true), &json!(true)),
            "{format:?}"
        );
        // The text is the one of the book, not what the AI typed.
        assert_eq!(made["bookContent"]["quote"], "She laughed");
        assert!(made["bookContent"]["notice"].is_string());
        assert_eq!(
            (&card["kind"], &card["body"], &card["source"]),
            (&json!("text"), &json!("Ela riu."), &json!("ai"))
        );
        let segment = if format == BookFormat::Txt { 0 } else { 1 };
        assert_eq!(card["place"]["segment"], segment, "{format:?}");
        let anchor = match format {
            BookFormat::Pdf => json!({ "page": 1, "y": 0.2, "x": 0.25 }),
            _ => json!({ "cfi": CFI }),
        };
        assert_eq!(card["place"]["anchor"], anchor, "{format:?}");
        // The book gets no highlight for it.
        assert!(setup.store().library.highlights(&id).unwrap().is_empty());
        setup.assert_told_once(&id);
    }
}

#[test]
fn a_card_may_have_no_passage() {
    let setup = setup("topic");
    let id = setup.book(BookFormat::Epub);
    let made = setup.create(&id, json!({ "text": "Capítulo 1" })).unwrap();
    assert_eq!(
        (&made["created"], &made["placed"]),
        (&json!(true), &json!(false))
    );
    assert_eq!(setup.canvas(&id)["nodes"][0].get("place"), None);
    assert!(
        setup.asked.try_recv().is_err(),
        "the reader has nothing to find"
    );
    setup.assert_told_once(&id);
}

#[test]
fn a_card_comes_with_its_arrow() {
    let setup = setup("from");
    let id = setup.book(BookFormat::Epub);
    let mine = card(json!({}));
    setup.save(&id, json!({ "nodes": [mine] }));
    let args = json!({ "from": mine["id"], "label": "causa" });
    let made = setup.made(&id, args);
    let canvas = setup.canvas(&id);
    let edge = &canvas["edges"][0];
    assert_eq!(
        (&edge["fromId"], &edge["toId"], &edge["label"]),
        (&mine["id"], &json!(made), &json!("causa"))
    );
    // The card of the user is the same, and the new one is not over it.
    let kept = &canvas["nodes"][0];
    assert_eq!(kept, &mine);
    assert!(!overlap(kept, &canvas["nodes"][1]), "{canvas}");
    setup.assert_told_once(&id);
}

#[test]
fn a_card_is_never_over_another_nor_over_a_drawing() {
    let setup = setup("spots");
    let id = setup.book(BookFormat::Epub);
    let mine = card(json!({}));
    let stroke = json!({ "id": new_id(), "tool": "pen", "color": null, "size": 4.0,
        "points": [330.0, -60.0, 700.0, 60.0], "pressures": null, "drawnAt": 1 });
    setup.save(&id, json!({ "nodes": [mine], "strokes": [stroke] }));
    for _ in 0..6 {
        setup.made(&id, json!({ "from": mine["id"] }));
    }
    setup.made(&id, json!({}));
    let canvas = setup.canvas(&id);
    let mut rects = canvas["nodes"].as_array().unwrap().clone();
    assert_eq!(rects.len(), 8);
    rects.push(json!({ "x": 330.0, "y": -60.0, "w": 370.0, "h": 120.0 }));
    for (index, a) in rects.iter().enumerate() {
        for b in &rects[index + 1..] {
            assert!(!overlap(a, b), "{a} over {b}");
        }
    }
}

#[test]
fn a_card_that_cannot_be_is_refused_and_leaves_nothing() {
    let setup = setup("refused");
    let other = setup.book(BookFormat::Epub);
    let theirs = card(json!({}));
    setup.save(&other, json!({ "nodes": [theirs] }));
    let id = setup.book(BookFormat::Epub);
    let before = setup.canvas(&id);
    for (args, code) in [
        (json!({ "text": "" }), "card_empty"),
        (json!({ "text": " \n " }), "card_empty"),
        (json!({ "text": "a".repeat(1_001) }), "canvas_text_too_long"),
        (json!({ "quote": "Bentinho wept" }), "passage_not_found"),
        (json!({ "quote": "  " }), "nothing_to_highlight"),
        (json!({ "quote": "a".repeat(2_001) }), "passage_too_long"),
        (
            json!({ "quote": "Capitu", "chapter": 9 }),
            "chapter_not_found",
        ),
        (json!({ "quote": "Capitu", "page": 1 }), "page_not_found"),
        (
            json!({ "quote": "Capitu", "occurrence": 9 }),
            "occurrence_not_found",
        ),
        (json!({ "from": new_id() }), "card_not_found"),
        (json!({ "from": "../x" }), "card_not_found"),
        // Of another book.
        (
            json!({ "from": theirs["id"], "quote": "She laughed" }),
            "card_not_found",
        ),
        (json!({ "book_id": other }), "another_book_open"),
        (json!({ "book_id": "" }), "another_book_open"),
    ] {
        assert_eq!(setup.create(&id, args.clone()), refused(code), "{args}");
        setup.assert_untouched(&id, &before);
    }
    let mine = setup.made(&id, json!({}));
    setup.assert_told_once(&id);
    let before = setup.canvas(&id);
    let args = json!({ "from": mine, "label": "a".repeat(201) });
    assert_eq!(setup.create(&id, args), refused("canvas_text_too_long"));
    setup.assert_untouched(&id, &before);
}

#[test]
fn a_repeated_passage_gives_its_places_and_makes_no_card() {
    let setup = setup("repeated");
    let id = setup.book(BookFormat::Epub);
    let args = json!({ "quote": "Capitu came in" });
    let answer = setup.create(&id, args).unwrap();
    assert_eq!(
        (&answer["created"], &answer["reason"], &answer["total"]),
        (&json!(false), &json!("repeated"), &json!(2))
    );
    let places = answer["bookContent"]["places"].as_array().unwrap();
    assert_eq!(places[1]["occurrence"], 2);
    setup.assert_untouched(&id, &json!({ "nodes": [], "edges": [] }));

    let args = json!({ "quote": "Capitu came in", "occurrence": 2 });
    let made = setup.create_placed(BookFormat::Epub, &id, args).unwrap();
    assert_eq!(made["created"], true);
    assert_eq!(setup.canvas(&id)["nodes"][0]["place"]["segment"], 1);
}

/// The window must not choose where a card leads: the app checks what it says.
#[test]
fn a_place_with_another_text_makes_no_card() {
    let setup = setup("another-place");
    let id = setup.book(BookFormat::Epub);
    for wrong in [
        json!(null),
        json!({ "quote": "Outro" }),
        json!({ "offset": 1 }),
        json!({ "segment": 0 }),
        json!({ "anchor": { "cfi": "javascript:alert(1)" } }),
    ] {
        let answer = setup.create_while(
            &id,
            json!({ "quote": "She laughed" }),
            |asked| match wrong.is_null() {
                true => Value::Null,
                false => with(&place(BookFormat::Epub, asked), wrong.clone()),
            },
        );
        assert_eq!(answer, refused("passage_not_placed"), "{wrong}");
    }
    setup.assert_untouched(&id, &json!({ "nodes": [], "edges": [] }));
}

/// The reader cannot tell places in a book of fixed pages: the card is still useful.
#[test]
fn in_a_book_of_fixed_pages_the_card_leads_nowhere_and_says_so() {
    let setup = setup("fixed");
    let id = setup.book(BookFormat::Epub);
    let args = json!({ "quote": "She laughed" });
    let made = setup.create_while(&id, args, |_| json!("fixed_layout"));
    let made = made.unwrap();
    assert_eq!(
        (&made["created"], &made["placed"], &made["reason"]),
        (
            &json!(true),
            &json!(false),
            &json!("book_not_highlightable")
        )
    );
    assert_eq!(setup.canvas(&id)["nodes"][0].get("place"), None);
    setup.assert_told_once(&id);
}

#[test]
fn a_book_opened_while_the_reader_looks_gets_no_card() {
    let setup = setup("switched");
    let other = setup.book(BookFormat::Epub);
    let id = setup.book(BookFormat::Epub);
    let answer = setup.create_while(&id, json!({ "quote": "She laughed" }), |asked| {
        setup.open(&other);
        place(BookFormat::Epub, asked)
    });
    assert_eq!(answer, refused("another_book_open"));
    for book in [&id, &other] {
        assert_eq!(setup.canvas(book)["nodes"], json!([]));
    }
    setup.assert_not_told();
}

/// A card at its own place in a grid.
fn in_grid(n: u32, change: Value) -> Value {
    let (x, y) = (f64::from(n % 60) * 300.0, f64::from(n / 60) * 150.0);
    with(&card(json!({ "x": x, "y": y })), change)
}

/// A book that tells the AI to fill the board does not get past the limit of the AI, which
/// the cards of the user do not use up.
#[test]
fn the_ai_makes_a_limited_number_of_cards() {
    let setup = setup("full");
    let id = setup.book(BookFormat::Epub);
    let mine = (0..2_500).map(|n| in_grid(n, json!({})));
    let of_ai = (2_500..4_499).map(|n| in_grid(n, json!({ "source": "ai" })));
    let cards: Vec<_> = mine.chain(of_ai).collect();
    let (from, last) = (cards[0]["id"].clone(), cards[4_498]["id"].clone());
    setup.save(&id, json!({ "nodes": cards }));
    setup.made(&id, json!({ "from": from }));
    setup.assert_told_once(&id);
    // Neither with a passage: the reader is not even asked.
    for args in [json!({}), json!({ "quote": "She laughed" })] {
        assert_eq!(setup.create(&id, args), refused("ai_cards_full"));
    }
    assert_eq!(setup.canvas(&id)["nodes"].as_array().unwrap().len(), 4_500);
    setup.assert_not_told();
    // The user goes on, and makes room by deleting one of the AI.
    setup.save(&id, json!({ "nodes": [card(json!({}))] }));
    assert_eq!(setup.create(&id, json!({})), refused("ai_cards_full"));
    setup.save(&id, json!({ "removedNodes": [last] }));
    setup.made(&id, json!({}));
}

#[test]
fn the_ai_draws_a_limited_number_of_arrows() {
    let setup = setup("arrows-full");
    let id = setup.book(BookFormat::Epub);
    let cards: Vec<_> = (0..70).map(|n| in_grid(n, json!({}))).collect();
    setup.save(&id, json!({ "nodes": cards }));
    let ids: Vec<_> = cards.iter().map(|card| &card["id"]).collect();
    let pairs = ids
        .iter()
        .flat_map(|a| ids.iter().map(move |b| (*a, *b)))
        .filter(|(a, b)| a != b);
    let pairs: Vec<_> = pairs.take(4_001).collect();
    let library = &setup.store().library;
    let id_of = |id: &Value| id.as_str().unwrap().to_owned();
    for (a, b) in &pairs[..4_000] {
        let made = library.add_ai_edge(&id, &id_of(a), &id_of(b), "");
        assert!(made.unwrap().created);
    }
    let (a, b) = pairs[4_000];
    assert_eq!(
        setup.link(&id, a, b, Value::Null),
        refused("ai_arrows_full")
    );
    // One that is there is not one more, and the user goes on.
    let (c, d) = pairs[0];
    let there = setup.link(&id, c, d, Value::Null).unwrap();
    assert_eq!(there["created"], false);
    let edge = json!({ "id": new_id(), "fromId": a, "toId": b, "label": "" });
    setup.save(&id, json!({ "edges": [edge] }));
}

#[test]
fn a_card_of_the_ai_is_where_the_ai_put_it_until_the_user_moves_it() {
    let setup = setup("placed-by");
    let id = setup.book(BookFormat::Epub);
    setup.made(&id, json!({}));
    let nodes = setup.store().library.canvas_nodes(&id).unwrap();
    assert_eq!(nodes[0].source, NoteSource::Ai);
    let placed_by = || -> String {
        let conn = rusqlite::Connection::open(setup.dir.join("readyomu.db")).unwrap();
        let sql = "SELECT iif(ai_place = json_array(x, y, w, h) AND group_id IS NULL, 'ai', 'user')
             FROM canvas_nodes";
        conn.query_row(sql, [], |row| row.get(0)).unwrap()
    };
    assert_eq!(placed_by(), "ai");
    let moved = with(&setup.canvas(&id)["nodes"][0], json!({ "x": 5_000.0 }));
    setup.save(&id, json!({ "nodes": [moved] }));
    assert_eq!(placed_by(), "user");
}

// --- link_canvas_cards ---

#[test]
fn cards_are_linked_once() {
    let setup = setup("link");
    let id = setup.book(BookFormat::Epub);
    let (a, b) = (card(json!({})), card(json!({ "x": 900.0 })));
    setup.save(&id, json!({ "nodes": [a, b] }));
    let made = setup
        .link(&id, &a["id"], &b["id"], json!("leva a"))
        .unwrap();
    assert_eq!(made["created"], true);
    let canvas = setup.canvas(&id);
    let edge = json!({ "id": made["id"], "fromId": a["id"], "toId": b["id"], "label": "leva a" });
    assert_eq!(canvas["edges"], json!([edge]));
    assert_eq!(canvas["nodes"], json!([a, b]));
    setup.assert_told_once(&id);

    let again = setup.link(&id, &a["id"], &b["id"], json!("outro")).unwrap();
    assert_eq!(
        (&again["created"], &again["id"]),
        (&json!(false), &made["id"])
    );
    setup.assert_untouched(&id, &canvas);
    // The other way is another arrow, and it needs no text.
    let back = setup.link(&id, &b["id"], &a["id"], Value::Null).unwrap();
    assert_eq!(back["created"], true);
    assert_eq!(setup.canvas(&id)["edges"][1]["label"], "");
}

#[test]
fn an_arrow_that_cannot_be_is_refused() {
    let setup = setup("link-refused");
    let other = setup.book(BookFormat::Epub);
    let theirs = card(json!({}));
    setup.save(&other, json!({ "nodes": [theirs] }));
    let id = setup.book(BookFormat::Epub);
    let (a, b) = (card(json!({})), card(json!({ "x": 900.0 })));
    setup.save(&id, json!({ "nodes": [a, b] }));
    let before = setup.canvas(&id);
    let (a, b) = (&a["id"], &b["id"]);
    for (book, from, to, label, code) in [
        (&id, a, &theirs["id"], json!(null), "card_not_found"),
        (&id, &theirs["id"], b, json!(null), "card_not_found"),
        (&id, a, &json!("x' OR 1=1"), json!(null), "card_not_found"),
        (&id, a, a, json!(null), "card_to_itself"),
        (&id, a, b, json!("a".repeat(201)), "canvas_text_too_long"),
        (&other, a, b, json!(null), "another_book_open"),
    ] {
        let answer = setup.link(book, from, to, label);
        assert_eq!(answer, refused(code), "{from} {to}");
        setup.assert_untouched(&id, &before);
    }
}

// --- read_canvas ---

#[test]
fn the_ai_reads_what_each_card_shows_and_its_arrows() {
    let setup = setup("read");
    let id = setup.book(BookFormat::Epub);
    let highlight = json!({ "segment": 1, "offset": 13, "anchor": { "cfi": CFI },
        "quote": "Capitu", "prefix": "", "suffix": "" });
    let body = json!({ "bookId": id, "place": highlight, "color": "green", "note": "Olhos" });
    let highlight = setup.app.invoke("create_highlight", body).unwrap();
    let body = json!({ "bookId": id, "place": null, "body": "Uma nota" });
    let note = setup.app.invoke("create_note", body).unwrap();
    let mine = [
        card(json!({ "kind": "highlight", "highlightId": highlight["id"], "body": "" })),
        card(json!({ "kind": "note", "noteId": note["id"], "body": "" })),
        card(json!({ "kind": "group", "body": "Grupo" })),
    ];
    setup.save(&id, json!({ "nodes": mine }));
    let args = json!({ "quote": "cold night", "from": mine[0]["id"], "label": "antes" });
    let made = setup.create_placed(BookFormat::Epub, &id, args).unwrap();

    let answer = setup.read(Value::Null);
    assert_eq!(
        (&answer["bookId"], &answer["next"]),
        (&json!(id), &Value::Null)
    );
    assert!(answer["bookContent"]["notice"].is_string());
    let items = answer["bookContent"]["items"].as_array().unwrap();
    let seen = |item: &Value| {
        let fields = ["kind", "source", "text", "note"];
        fields.map(|field| item[field].as_str().unwrap_or("-").to_owned())
    };
    let cards: Vec<_> = items[..4].iter().map(seen).collect();
    assert_eq!(
        cards,
        [
            ["highlight", "user", "Capitu", "Olhos"],
            ["note", "user", "Uma nota", "-"],
            ["group", "user", "Grupo", "-"],
            ["text", "ai", "Uma ideia", "-"],
        ]
    );
    assert_eq!(items[0]["chapter"]["number"], 2);
    assert_eq!(items[1]["chapter"], Value::Null);
    assert_eq!(items[3]["chapter"]["number"], 1);
    assert_eq!(items[3]["id"], made["id"]);
    let arrow = &items[4];
    assert_eq!(arrow["kind"], "arrow");
    assert_eq!(
        (&arrow["from"], &arrow["to"], &arrow["text"]),
        (&mine[0]["id"], &made["id"], &json!("antes"))
    );
    assert_eq!(items.len(), 5);
}

#[test]
fn a_big_board_comes_in_parts_that_fit_an_answer() {
    let setup = setup("parts");
    let id = setup.book(BookFormat::Epub);
    let cards: Vec<_> = (0..150)
        .map(|n| card(json!({ "body": format!("{n} {}", "ã".repeat(300)) })))
        .collect();
    let long = card(json!({ "body": "é".repeat(32_000) }));
    let edges: Vec<_> = (1..150)
        .map(|n| {
            json!({ "id": new_id(), "fromId": cards[0]["id"], "toId": cards[n]["id"],
                "label": "ã".repeat(200) })
        })
        .collect();
    let mut nodes = cards.clone();
    nodes.push(long);
    setup.save(&id, json!({ "nodes": nodes, "edges": edges }));
    let (mut ids, mut cursor) = (Vec::new(), Value::Null);
    loop {
        let answer = setup.read(cursor);
        let items = answer["bookContent"]["items"].as_array().unwrap();
        assert!(!items.is_empty());
        let texts = items.iter().map(|item| item["text"].as_str().unwrap());
        assert!(texts.map(|text| text.chars().count()).sum::<usize>() <= 20_000);
        ids.extend(items.iter().map(|item| item["id"].clone()));
        cursor = answer["next"].clone();
        if cursor.is_null() {
            break;
        }
    }
    let nodes = nodes.iter().chain(&edges);
    assert_eq!(
        ids,
        nodes.map(|item| item["id"].clone()).collect::<Vec<_>>()
    );
    // Past the end there is nothing, and it is no error.
    let past = setup.read(json!(100_000));
    assert_eq!(past["bookContent"]["items"], json!([]));
}

#[test]
fn an_empty_board_and_no_open_book() {
    let setup = setup("empty");
    let none = json!({ "cursor": null });
    assert_eq!(setup.call("read_canvas", none), refused("no_book_open"));
    setup.book(BookFormat::Epub);
    let answer = setup.read(Value::Null);
    assert_eq!(answer["bookContent"]["items"], json!([]));
}

// --- arrange_canvas ---

fn node<'a>(canvas: &'a Value, id: &str) -> &'a Value {
    let nodes = canvas["nodes"].as_array().unwrap();
    nodes.iter().find(|node| node["id"] == id).expect("a card")
}

#[test]
fn only_the_cards_the_user_did_not_touch_are_arranged() {
    let setup = setup("arrange");
    let id = setup.book(BookFormat::Epub);
    let topic = setup.made(&id, json!({ "text": "Tema" }));
    let from_topic = || setup.made(&id, json!({ "from": topic }));
    let [first, moved, resized, grouped] = [(); 4].map(|()| from_topic());
    let last = setup.made(&id, json!({ "from": first }));
    let canvas = setup.canvas(&id);
    let mine = card(json!({ "x": 600.0, "y": 0.0 }));
    let group = card(json!({ "kind": "group", "x": -3_000.0, "w": 600.0, "h": 400.0 }));
    setup.save(
        &id,
        json!({ "nodes": [mine, group,
            with(node(&canvas, &moved), json!({ "x": -900.0, "y": 700.0 })),
            with(node(&canvas, &resized), json!({ "h": 300.0 })),
            with(node(&canvas, &grouped), json!({ "groupId": group["id"] })),
        ] }),
    );
    let before = setup.canvas(&id);
    while setup.changes.try_recv().is_ok() {}

    let answer = setup.call("arrange_canvas", json!({ "book_id": id }));
    let answer = answer.unwrap();
    assert!(answer["moved"].as_u64().unwrap() > 0, "{answer}");
    setup.assert_told_once(&id);
    let after = setup.canvas(&id);
    for kept in [&moved, &resized, &grouped] {
        assert_eq!(node(&after, kept), node(&before, kept));
    }
    for kept in [&mine, &group] {
        let kept = kept["id"].as_str().unwrap();
        assert_eq!(node(&after, kept), node(&before, kept));
    }
    assert_eq!(after["edges"], before["edges"]);
    let x = |id: &str| node(&after, id)["x"].as_f64().unwrap();
    assert!(x(&topic) < x(&first) && x(&first) < x(&last), "{after}");
    let nodes = after["nodes"].as_array().unwrap();
    for arranged in [&topic, &first, &last] {
        let arranged = node(&after, arranged);
        for other in nodes.iter().filter(|other| other["id"] != arranged["id"]) {
            assert!(!overlap(arranged, other), "{arranged} over {other}");
        }
    }

    // In order already: nothing moves and the window hears nothing.
    let again = setup.call("arrange_canvas", json!({ "book_id": id }));
    assert_eq!(again.unwrap()["moved"], 0);
    setup.assert_untouched(&id, &after);
}

/// What the AI arranged is still where the AI put it: it may arrange it again.
#[test]
fn an_arranged_card_may_be_arranged_again() {
    let setup = setup("arrange-again");
    let id = setup.book(BookFormat::Epub);
    let topic = setup.made(&id, json!({}));
    let first = setup.made(&id, json!({ "from": topic }));
    let arrange = || {
        setup
            .call("arrange_canvas", json!({ "book_id": id }))
            .unwrap()
    };
    arrange();
    let before = node(&setup.canvas(&id), &first).clone();
    for _ in 0..3 {
        setup.made(&id, json!({ "from": topic }));
    }
    assert!(arrange()["moved"].as_u64().unwrap() > 0);
    assert_ne!(node(&setup.canvas(&id), &first), &before);
}

#[test]
fn only_the_open_book_is_arranged() {
    let setup = setup("arrange-other");
    let other = setup.book(BookFormat::Epub);
    let topic = setup.made(&other, json!({}));
    setup.made(&other, json!({ "from": topic }));
    let id = setup.book(BookFormat::Epub);
    let before = setup.canvas(&other);
    while setup.changes.try_recv().is_ok() {}
    let answer = setup.call("arrange_canvas", json!({ "book_id": other }));
    assert_eq!(answer, refused("another_book_open"));
    let answer = setup.call("arrange_canvas", json!({ "book_id": id }));
    assert_eq!(answer.unwrap()["moved"], 0);
    setup.assert_untouched(&other, &before);
}

// --- What the window sends back and what the AI placed (review of T40) ---

impl Setup {
    /// A topic and two cards from it, in order.
    fn arranged(&self, id: &str) -> [String; 3] {
        let topic = self.made(id, json!({}));
        let first = self.made(id, json!({ "from": topic }));
        let second = self.made(id, json!({ "from": topic }));
        self.arrange(id);
        [topic, first, second]
    }

    fn arrange(&self, id: &str) -> u64 {
        let answer = self.call("arrange_canvas", json!({ "book_id": id }));
        answer.unwrap()["moved"].as_u64().unwrap()
    }
}

/// The user drags a card of the AI and undoes it: it is where the AI put it again.
#[test]
fn a_card_put_back_where_the_ai_had_it_is_arranged_again() {
    let setup = setup("undo-move");
    let id = setup.book(BookFormat::Epub);
    let [topic, first, _] = setup.arranged(&id);
    let card = node(&setup.canvas(&id), &first).clone();
    setup.save(
        &id,
        json!({ "nodes": [with(&card, json!({ "x": -900.0 }))] }),
    );
    setup.save(&id, json!({ "nodes": [card] }));
    setup.made(&id, json!({ "from": topic }));
    setup.arrange(&id);
    assert_ne!(node(&setup.canvas(&id), &first), &card, "it moved");
}

/// Undo takes the cards of the AI out, and redo brings them back.
#[test]
fn cards_of_the_ai_that_come_back_are_arranged_again() {
    let setup = setup("undo-redo");
    let id = setup.book(BookFormat::Epub);
    let [topic, first, second] = setup.arranged(&id);
    let canvas = setup.canvas(&id);
    setup.save(&id, json!({ "removedNodes": [topic, first, second] }));
    let back = json!({ "nodes": canvas["nodes"], "edges": canvas["edges"] });
    setup.save(&id, back);
    setup.made(&id, json!({ "from": topic }));
    setup.arrange(&id);
    assert_ne!(node(&setup.canvas(&id), &first), node(&canvas, &first));
}

/// Undoing what the AI arranged is not choosing a place for each card.
#[test]
fn what_the_ai_arranged_and_the_user_undid_may_be_arranged_again() {
    let setup = setup("undo-arrange");
    let id = setup.book(BookFormat::Epub);
    let topic = setup.made(&id, json!({}));
    for _ in 0..3 {
        setup.made(&id, json!({ "from": topic }));
    }
    let before = setup.canvas(&id);
    let moved = setup.arrange(&id);
    assert!(moved > 0);
    let after = setup.canvas(&id);
    setup.save(&id, json!({ "nodes": before["nodes"] }));
    assert_eq!(setup.arrange(&id), moved);
    assert_eq!(setup.canvas(&id)["nodes"], after["nodes"]);
}

/// The window saves a text over a board it read before the AI arranged it.
#[test]
fn a_new_text_or_color_does_not_undo_what_the_ai_arranged() {
    let setup = setup("old-place");
    let id = setup.book(BookFormat::Epub);
    let topic = setup.made(&id, json!({}));
    let first = setup.made(&id, json!({ "from": topic }));
    setup.made(&id, json!({ "from": topic }));
    let old = node(&setup.canvas(&id), &topic).clone();
    let old_first = node(&setup.canvas(&id), &first).clone();
    assert!(setup.arrange(&id) > 0);
    let arranged = setup.canvas(&id);
    let texts = [&old, &old_first].map(|card| with(card, json!({ "body": "a", "color": "green" })));
    setup.save(
        &id,
        json!({ "nodes": texts, "unmovedNodes": [topic, first] }),
    );
    let now = setup.canvas(&id);
    for card in [&topic, &first] {
        let expected = with(
            node(&arranged, card),
            json!({ "body": "a", "color": "green" }),
        );
        assert_eq!(node(&now, card), &expected);
    }
    assert_eq!(setup.arrange(&id), 0, "still in order");
    setup.made(&id, json!({ "from": topic }));
    assert!(setup.arrange(&id) > 0, "and still of the AI");
}

#[test]
fn the_cards_that_did_not_move_are_checked_like_the_others() {
    let setup = setup("unmoved-ids");
    let id = setup.book(BookFormat::Epub);
    let none = json!({ "nodes": [], "edges": [], "removedNodes": [], "removedEdges": [] });
    let too_many: Vec<_> = (0..100_001).map(|_| new_id()).collect();
    for unmoved in [json!(["../x"]), json!(too_many)] {
        let changes = with(&none, json!({ "unmovedNodes": unmoved }));
        let body = json!({ "bookId": id, "changes": changes });
        let saved = setup.app.invoke("save_canvas", body);
        assert_eq!(saved, Err(json!({ "code": "invalid_value" })));
    }
}
