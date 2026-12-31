//! The canvas commands, called the way the window calls them.

mod common;

use std::path::PathBuf;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Added, Database, NewBook, Store, new_id};
use serde_json::{Value, json};
use tauri::Manager;

const CFI: &str = "epubcfi(/6/4!/4/2,/1:0,/1:9)";

struct Board {
    app: TestApp,
    dir: PathBuf,
    book: String,
}

fn new_book(title: &str) -> NewBook {
    NewBook {
        id: new_id(),
        file_hash: format!("hash of {title}"),
        format: BookFormat::Epub,
        title: title.into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    }
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

fn id(item: &Value) -> &str {
    item["id"].as_str().unwrap()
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

fn text(body: &str) -> Value {
    node(json!({ "body": body }))
}

fn group(title: &str) -> Value {
    node(json!({ "kind": "group", "body": title, "w": 600.0, "h": 400.0 }))
}

fn edge(from: &Value, to: &Value, label: &str) -> Value {
    json!({ "id": new_id(), "fromId": from["id"], "toId": to["id"], "label": label })
}

impl Board {
    fn new(test: &str) -> Self {
        let dir = data_dir(&format!("canvas-{test}"));
        let app = TestApp::start(&dir);
        let book = add_book(&app, "Livro");
        Self { app, dir, book }
    }

    fn save_to(&self, book: &str, changes: Value) -> Result<Value, Value> {
        let none = json!({ "nodes": [], "edges": [], "removedNodes": [], "removedEdges": [] });
        let body = json!({ "bookId": book, "changes": with(&none, changes) });
        self.app.invoke("save_canvas", body)
    }

    fn save(&self, changes: Value) -> Result<Value, Value> {
        self.save_to(&self.book, changes)
    }

    fn get(&self) -> Value {
        let body = json!({ "bookId": self.book });
        self.app.invoke("get_canvas", body).unwrap()
    }

    fn list(&self) -> Value {
        self.app.invoke("list_canvases", json!({})).unwrap()
    }

    fn highlight(&self, book: &str, quote: &str, note: Option<&str>) -> Value {
        let place = json!({
            "segment": 2, "offset": 40, "anchor": { "cfi": CFI },
            "quote": quote, "prefix": "", "suffix": "",
        });
        let body = json!({ "bookId": book, "place": place, "color": "green", "note": note });
        self.app.invoke("create_highlight", body).unwrap()
    }

    fn note(&self, book: &str, body: &str) -> Value {
        let body = json!({ "bookId": book, "place": null, "body": body });
        self.app.invoke("create_note", body).unwrap()
    }

    fn remove_book(&self, keep_notes: bool) {
        let body = json!({ "bookId": self.book, "keepNotes": keep_notes });
        self.app.invoke("remove_book", body).unwrap();
    }

    fn rows(&self, table: &str) -> u32 {
        let conn = rusqlite::Connection::open(self.dir.join("readyomu.db")).unwrap();
        let sql = format!("SELECT count(*) FROM {table}");
        conn.query_row(&sql, [], |row| row.get(0)).unwrap()
    }
}

fn store(app: &TestApp) -> &Store {
    app.0.state::<Database>().inner().store().unwrap()
}

fn add_book(app: &TestApp, title: &str) -> String {
    let book = new_book(title);
    assert_eq!(store(app).library.add_book(&book).unwrap(), Added::New);
    book.id
}

#[test]
fn only_the_local_main_window_may_call_the_commands() {
    let board = Board::new("acl");
    let (other, main) = (board.app.open("other"), board.app.main());
    let changes = json!({ "nodes": [], "edges": [], "removedNodes": [], "removedEdges": [] });
    for (cmd, body) in [
        ("list_canvases", json!({})),
        ("get_canvas", json!({ "bookId": board.book })),
        (
            "save_canvas",
            json!({ "bookId": board.book, "changes": changes }),
        ),
    ] {
        board.app.invoke(cmd, body.clone()).expect("main window");
        for (url, window) in [(LOCAL_URL, &other), ("https://example.com", &main)] {
            assert_denied_by_acl(board.app.invoke_from(url, window, cmd, body.clone()));
        }
    }
}

#[test]
fn unknown_and_removed_books_are_refused() {
    let board = Board::new("books");
    let both = |book: &str, expected: &str| {
        let get = board.app.invoke("get_canvas", json!({ "bookId": book }));
        assert_eq!(get, code(expected), "get {book}");
        let save = board.save_to(book, json!({ "nodes": [text("a")] }));
        assert_eq!(save, code(expected), "save {book}");
    };
    both("../x", "invalid_book_id");
    both(&new_id(), "not_found");
    board.remove_book(true);
    both(&board.book, "not_found");
}

#[test]
fn a_new_canvas_is_empty() {
    let board = Board::new("empty");
    assert_eq!(board.get(), json!({ "nodes": [], "edges": [] }));
    assert_eq!(board.list(), json!([]));
}

#[test]
fn cards_arrows_and_groups_are_still_there_after_restarting() {
    let board = Board::new("restart");
    let highlight = board.highlight(&board.book, "trecho", None);
    let note = board.note(&board.book, "nota");
    let frame = group("Ideias");
    let from_highlight = node(json!({ "kind": "highlight", "highlightId": highlight["id"] }));
    let from_note = node(json!({ "kind": "note", "noteId": note["id"], "color": "pink" }));
    let own = with(&text("Meu texto"), json!({ "groupId": frame["id"] }));
    // The card comes before its group: the order does not matter.
    let nodes = json!([own, from_highlight, from_note, frame]);
    let edges = json!([edge(&own, &from_note, "leva a"), edge(&frame, &own, "")]);
    board
        .save(json!({ "nodes": nodes, "edges": edges }))
        .unwrap();
    let saved = json!({ "nodes": nodes, "edges": edges });
    assert_eq!(board.get(), saved);

    let Board { app, dir, book } = board;
    drop(app);
    let app = TestApp::start(&dir);
    let after = app.invoke("get_canvas", json!({ "bookId": book }));
    assert_eq!(after.unwrap(), saved);
}

#[test]
fn a_save_changes_only_what_it_carries() {
    let board = Board::new("changes");
    let (a, b, c) = (text("a"), text("b"), text("c"));
    let (ab, bc) = (edge(&a, &b, ""), edge(&b, &c, ""));
    board
        .save(json!({ "nodes": [a, b, c], "edges": [ab, bc] }))
        .unwrap();

    let moved = with(&b, json!({ "x": 900.0, "body": "b2", "color": "blue" }));
    let named = with(&bc, json!({ "label": "porque" }));
    board
        .save(json!({ "nodes": [moved], "edges": [named] }))
        .unwrap();
    assert_eq!(
        board.get(),
        json!({ "nodes": [a, moved, c], "edges": [ab, named] })
    );
}

#[test]
fn a_card_takes_any_color() {
    let board = Board::new("any-color");
    let card = with(&text("a"), json!({ "color": "#A0B1C2" }));
    board.save(json!({ "nodes": [card] })).unwrap();
    let saved = with(&card, json!({ "color": "#a0b1c2" }));
    assert_eq!(board.get()["nodes"], json!([saved]));
}

#[test]
fn each_board_keeps_its_own_background() {
    let board = Board::new("background");
    let other = add_book(&board.app, "Outro");
    let card = text("a");
    board
        .save(json!({ "nodes": [card], "background": "#1E2A3B" }))
        .unwrap();
    assert_eq!(board.get()["background"], "#1e2a3b");
    // A save that says nothing about it leaves it there.
    board
        .save(json!({ "nodes": [with(&card, json!({ "x": 5.0 }))] }))
        .unwrap();
    assert_eq!(board.get()["background"], "#1e2a3b");
    board.save(json!({ "background": "#ffffff" })).unwrap();
    let theirs = json!({ "bookId": other });
    let theirs = board.app.invoke("get_canvas", theirs).unwrap();
    assert_eq!(theirs["background"], Value::Null);

    let Board { app, dir, book } = board;
    drop(app);
    let app = TestApp::start(&dir);
    let board = Board { app, dir, book };
    assert_eq!(board.get()["background"], "#ffffff");
    // Null: the one of the theme again.
    board.save(json!({ "background": null })).unwrap();
    assert_eq!(board.get()["background"], Value::Null);
}

#[test]
fn a_bad_background_is_refused_with_the_whole_save() {
    let board = Board::new("bad-background");
    board.save(json!({ "background": "#1e2a3b" })).unwrap();
    for bad in ["", "yellow", "#fff", "#12345g", "#123456; color: red"] {
        let result = board.save(json!({ "nodes": [text("a")], "background": bad }));
        assert_eq!(result, code("invalid_color"), "{bad}");
    }
    assert_eq!(board.get()["nodes"], json!([]));
    assert_eq!(board.get()["background"], "#1e2a3b");
}

#[test]
fn a_bad_change_leaves_the_background_too() {
    let board = Board::new("background-undone");
    let lost = node(json!({ "groupId": new_id() }));
    let result = board.save(json!({ "nodes": [lost], "background": "#1e2a3b" }));
    assert_eq!(result, code("not_found"));
    assert_eq!(board.get()["background"], Value::Null);
}

#[test]
fn the_background_goes_and_stays_with_its_book() {
    let board = Board::new("background-book");
    board.save(json!({ "background": "#1e2a3b" })).unwrap();
    board.remove_book(true);
    let again = store(&board.app).library.add_book(&new_book("Livro"));
    assert_eq!(again.unwrap(), Added::Restored(board.book.clone()));
    assert_eq!(board.get()["background"], "#1e2a3b");
    board.remove_book(false);
    assert_eq!(board.rows("canvas_backgrounds"), 0);
}

#[test]
fn deleting_a_card_takes_its_arrows() {
    let board = Board::new("delete-card");
    let (a, b, c) = (text("a"), text("b"), text("c"));
    let (ab, bc, ca) = (edge(&a, &b, ""), edge(&b, &c, ""), edge(&c, &a, ""));
    board
        .save(json!({ "nodes": [a, b, c], "edges": [ab, bc, ca] }))
        .unwrap();
    board.save(json!({ "removedNodes": [a["id"]] })).unwrap();
    assert_eq!(board.get(), json!({ "nodes": [b, c], "edges": [bc] }));

    // Deleting again what is gone is fine: the interface may be behind.
    let gone = json!({ "removedNodes": [a["id"]], "removedEdges": [ab["id"], bc["id"]] });
    board.save(gone).unwrap();
    assert_eq!(board.get(), json!({ "nodes": [b, c], "edges": [] }));
}

#[test]
fn deleting_a_group_leaves_its_cards_where_they_are() {
    let board = Board::new("delete-group");
    let frame = group("Ideias");
    let card = with(&text("a"), json!({ "groupId": frame["id"] }));
    board.save(json!({ "nodes": [frame, card] })).unwrap();
    board
        .save(json!({ "removedNodes": [frame["id"]] }))
        .unwrap();
    let free = with(&card, json!({ "groupId": null }));
    assert_eq!(board.get()["nodes"], json!([free]));
}

#[test]
fn a_bad_change_undoes_the_whole_save() {
    let board = Board::new("all-or-nothing");
    let old = text("fica");
    board.save(json!({ "nodes": [old] })).unwrap();
    let before = board.get();

    let nowhere = json!({ "id": new_id() });
    let good = text("novo");
    let result = board.save(json!({
        "nodes": [good],
        "edges": [edge(&good, &nowhere, "")],
        "removedNodes": [old["id"]],
    }));
    assert_eq!(result, code("not_found"));
    assert_eq!(board.get(), before);
}

#[test]
fn bad_nodes_are_refused() {
    let board = Board::new("bad-nodes");
    let highlight = board.highlight(&board.book, "trecho", None);
    let note = board.note(&board.book, "nota");
    let (highlight, note) = (id(&highlight), id(&note));
    for (change, expected) in [
        (json!({ "id": "x" }), "invalid_value"),
        (json!({ "kind": "image" }), "invalid_value"),
        (json!({ "color": "red" }), "invalid_color"),
        (json!({ "color": "#fff" }), "invalid_color"),
        (json!({ "color": "#123456; color: red" }), "invalid_color"),
        (json!({ "x": 2_000_000.0 }), "invalid_value"),
        (json!({ "w": 1.0 }), "invalid_value"),
        (
            json!({ "body": "a".repeat(32_001) }),
            "canvas_text_too_long",
        ),
        (
            json!({ "kind": "group", "body": "a".repeat(201) }),
            "canvas_text_too_long",
        ),
        // Each kind points only to what it shows.
        (json!({ "kind": "highlight" }), "invalid_value"),
        (json!({ "kind": "note" }), "invalid_value"),
        (json!({ "highlightId": highlight }), "invalid_value"),
        (
            json!({ "kind": "highlight", "highlightId": highlight, "noteId": note }),
            "invalid_value",
        ),
        (
            json!({ "kind": "note", "noteId": note, "body": "cópia" }),
            "invalid_value",
        ),
        (
            json!({ "kind": "highlight", "highlightId": new_id() }),
            "not_found",
        ),
        (json!({ "kind": "note", "noteId": new_id() }), "not_found"),
        (json!({ "groupId": new_id() }), "not_found"),
    ] {
        let result = board.save(json!({ "nodes": [node(change.clone())] }));
        let shown: String = change.to_string().chars().take(90).collect();
        assert_eq!(result, code(expected), "{shown}");
    }
    assert_eq!(board.get()["nodes"], json!([]));
}

#[test]
fn a_group_holds_cards_but_no_groups() {
    let board = Board::new("nested");
    let (outer, card) = (group("Fora"), text("a"));
    board.save(json!({ "nodes": [outer, card] })).unwrap();
    let inner = with(&group("Dentro"), json!({ "groupId": outer["id"] }));
    let in_card = with(&text("b"), json!({ "groupId": card["id"] }));
    for bad in [inner, in_card] {
        let result = board.save(json!({ "nodes": [bad] }));
        assert_eq!(result, code("invalid_value"), "{bad}");
    }
    // Nor by turning a group that has cards into a card.
    let inside = with(&card, json!({ "groupId": outer["id"] }));
    board.save(json!({ "nodes": [inside] })).unwrap();
    let turned = with(&outer, json!({ "kind": "text" }));
    let result = board.save(json!({ "nodes": [turned] }));
    assert_eq!(result, code("invalid_value"));
}

#[test]
fn bad_arrows_are_refused() {
    let board = Board::new("bad-edges");
    let (a, b) = (text("a"), text("b"));
    board.save(json!({ "nodes": [a, b] })).unwrap();
    let good = edge(&a, &b, "");
    for (bad, expected) in [
        (with(&good, json!({ "id": "x" })), "invalid_value"),
        (edge(&a, &a, ""), "invalid_value"),
        (edge(&a, &b, &"a".repeat(201)), "canvas_text_too_long"),
        (edge(&a, &json!({ "id": new_id() }), ""), "not_found"),
    ] {
        let result = board.save(json!({ "edges": [bad] }));
        assert_eq!(result, code(expected), "{expected}");
    }
    assert_eq!(board.get()["edges"], json!([]));
}

/// The window sends whole ids and lists of a size a gesture makes; anything else is not from it.
#[test]
fn every_id_and_list_is_checked() {
    let board = Board::new("checked");
    let (a, b) = (text("a"), text("b"));
    board.save(json!({ "nodes": [a, b] })).unwrap();
    let good = edge(&a, &b, "");
    let ids = |count: usize| (0..count).map(|_| new_id()).collect::<Vec<_>>();
    for (what, bad) in [
        (
            "highlight",
            json!({ "nodes": [node(json!({ "kind": "highlight", "highlightId": "../x" }))] }),
        ),
        (
            "note",
            json!({ "nodes": [node(json!({ "kind": "note", "noteId": "../x" }))] }),
        ),
        (
            "group",
            json!({ "nodes": [node(json!({ "groupId": "../x" }))] }),
        ),
        (
            "from",
            json!({ "edges": [with(&good, json!({ "fromId": "../x" }))] }),
        ),
        (
            "to",
            json!({ "edges": [with(&good, json!({ "toId": "../x" }))] }),
        ),
        ("removed node", json!({ "removedNodes": ["../x"] })),
        ("removed arrow", json!({ "removedEdges": ["../x"] })),
        ("removed nodes", json!({ "removedNodes": ids(100_001) })),
        ("removed arrows", json!({ "removedEdges": ids(100_001) })),
    ] {
        assert_eq!(board.save(bad), code("invalid_value"), "{what}");
    }
    let most = json!({ "removedNodes": ids(20_000), "removedEdges": ids(20_000) });
    board.save(most).unwrap();
    assert_eq!(board.get()["nodes"], json!([a, b]));
}

#[test]
fn nothing_crosses_from_one_book_to_another() {
    let board = Board::new("other-book");
    let other = add_book(&board.app, "Outro");
    let (mine, theirs, their_group) = (text("meu"), text("deles"), group("deles"));
    board.save(json!({ "nodes": [mine] })).unwrap();
    let nodes = json!({ "nodes": [theirs, their_group] });
    board.save_to(&other, nodes).unwrap();
    let their_highlight = board.highlight(&other, "trecho", None);
    let their_note = board.note(&other, "nota");

    for bad in [
        json!({ "nodes": [with(&theirs, json!({ "body": "roubado" }))] }),
        json!({ "nodes": [node(json!({ "kind": "highlight", "highlightId": their_highlight["id"] }))] }),
        json!({ "nodes": [node(json!({ "kind": "note", "noteId": their_note["id"] }))] }),
        json!({ "nodes": [node(json!({ "groupId": their_group["id"] }))] }),
        json!({ "edges": [edge(&mine, &theirs, "")] }),
    ] {
        assert_eq!(board.save(bad.clone()), code("not_found"), "{bad}");
    }
    // Deleting reaches only the book's own.
    board
        .save(json!({ "removedNodes": [theirs["id"]] }))
        .unwrap();
    let body = json!({ "bookId": other });
    let after = board.app.invoke("get_canvas", body).unwrap();
    assert_eq!(after["nodes"], json!([theirs, their_group]));
}

#[test]
fn a_board_takes_as_many_cards_and_arrows_as_the_user_wants() {
    let board = Board::new("unlimited");
    let nodes: Vec<Value> = (0..2_500).map(|_| text("")).collect();
    let edges: Vec<Value> = (0..4_500)
        .map(|n| edge(&nodes[n % 2_500], &nodes[(n + 1 + n / 2_500) % 2_500], ""))
        .collect();
    let all = json!({ "nodes": nodes, "edges": edges });
    assert_eq!(board.save(all), Ok(Value::Null));
    assert_eq!(board.save(json!({ "nodes": [text("")] })), Ok(Value::Null));
    let saved = board.get();
    assert_eq!(saved["nodes"].as_array().unwrap().len(), 2_501);
    assert_eq!(saved["edges"].as_array().unwrap().len(), 4_500);
}

/// The board has no limit, but no gesture of the user makes a change this big.
#[test]
fn one_save_brings_a_limited_number_of_things() {
    let board = Board::new("huge-save");
    let ids = json!(vec![new_id(); 100_001]);
    for list in ["removedNodes", "removedEdges", "unmovedNodes"] {
        assert_eq!(
            board.save(json!({ list: ids })),
            code("invalid_value"),
            "{list}"
        );
    }
    let edges = vec![edge(&text(""), &text(""), ""); 100_001];
    assert_eq!(board.save(json!({ "edges": edges })), code("invalid_value"));
    let nodes = vec![text(""); 100_001];
    assert_eq!(board.save(json!({ "nodes": nodes })), code("invalid_value"));
}

#[test]
fn the_card_of_a_deleted_highlight_becomes_text() {
    let board = Board::new("highlight-deleted");
    let highlight = board.highlight(&board.book, "trecho", Some("minha nota"));
    let plain = board.highlight(&board.book, "sem nota", None);
    let card = |highlight: &Value, color: Value| {
        node(json!({ "kind": "highlight", "highlightId": highlight["id"], "color": color }))
    };
    let own_color = card(&highlight, json!("pink"));
    let its_color = card(&highlight, Value::Null);
    let without_note = card(&plain, Value::Null);
    let arrow = edge(&own_color, &its_color, "liga");
    let nodes = json!([own_color, its_color, without_note]);
    board
        .save(json!({ "nodes": nodes, "edges": [arrow] }))
        .unwrap();

    for deleted in [&highlight, &plain] {
        let body = json!({ "id": deleted["id"] });
        board.app.invoke("delete_highlight", body).unwrap();
    }
    let as_text = |card: &Value, body: &str, color: &str| {
        let change = json!({ "kind": "text", "highlightId": null, "body": body, "color": color });
        with(card, change)
    };
    let expected = json!([
        as_text(&own_color, "trecho\n\nminha nota", "pink"),
        as_text(&its_color, "trecho\n\nminha nota", "green"),
        as_text(&without_note, "sem nota", "green"),
    ]);
    assert_eq!(board.get(), json!({ "nodes": expected, "edges": [arrow] }));
    assert_eq!(board.rows("highlights"), 0);
}

#[test]
fn the_card_of_a_deleted_note_becomes_text() {
    let board = Board::new("note-deleted");
    let note = board.note(&board.book, "antes");
    let card = node(json!({ "kind": "note", "noteId": note["id"] }));
    board.save(json!({ "nodes": [card] })).unwrap();
    let edited = json!({ "id": note["id"], "body": "depois" });
    board.app.invoke("edit_note", edited).unwrap();
    let body = json!({ "id": note["id"] });
    board.app.invoke("delete_note", body).unwrap();

    let change = json!({ "kind": "text", "noteId": null, "body": "depois" });
    assert_eq!(board.get()["nodes"], json!([with(&card, change)]));
    assert_eq!(board.rows("notes"), 0);
}

/// A card of each kind, an arrow and a group: every reference a removal must cross.
fn full_board(board: &Board) -> Value {
    let highlight = board.highlight(&board.book, "trecho", None);
    let note = board.note(&board.book, "nota");
    let frame = group("Ideias");
    let grouped = json!({ "kind": "note", "noteId": note["id"], "groupId": frame["id"] });
    let nodes = json!([
        frame,
        node(json!({ "kind": "highlight", "highlightId": highlight["id"] })),
        node(grouped),
    ]);
    let edges = json!([edge(&nodes[1], &nodes[2], "liga")]);
    let saved = json!({ "nodes": nodes, "edges": edges });
    board.save(saved.clone()).unwrap();
    saved
}

#[test]
fn removing_a_book_with_its_annotations_takes_the_canvas() {
    let board = Board::new("remove-delete");
    full_board(&board);
    board.remove_book(false);
    for table in [
        "books",
        "highlights",
        "notes",
        "canvas_nodes",
        "canvas_edges",
    ] {
        assert_eq!(board.rows(table), 0, "{table}");
    }
}

#[test]
fn a_removed_book_keeps_its_canvas_until_it_comes_back() {
    let board = Board::new("remove-keep");
    let saved = full_board(&board);
    board.remove_book(true);
    assert_eq!(board.list(), json!([]));

    let again = store(&board.app).library.add_book(&new_book("Livro"));
    assert_eq!(again.unwrap(), Added::Restored(board.book.clone()));
    assert_eq!(board.get(), saved);
}

#[test]
fn the_list_counts_the_cards_of_each_book() {
    let board = Board::new("list");
    let other = add_book(&board.app, "Outro");
    add_book(&board.app, "Sem canvas");
    full_board(&board);
    board
        .save_to(&other, json!({ "nodes": [text("a")] }))
        .unwrap();

    let listed = board.list();
    let count = |book: &str| {
        let all = listed.as_array().unwrap();
        let found = all.iter().find(|canvas| canvas["bookId"] == book);
        found.map(|canvas| canvas["cards"].clone())
    };
    assert_eq!(listed.as_array().unwrap().len(), 2);
    // The group is not a card.
    assert_eq!(count(&board.book), Some(json!(2)));
    assert_eq!(count(&other), Some(json!(1)));
    assert!(listed[0]["updatedAt"].as_i64().unwrap() > 0);
}
