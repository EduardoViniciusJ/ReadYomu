//! The drawing on the canvas, through the commands the window calls.

mod common;

use std::path::PathBuf;

use common::{TestApp, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Added, Database, NewBook, Store, new_id};
use serde_json::{Value, json};
use tauri::Manager;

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

fn store(app: &TestApp) -> &Store {
    app.0.state::<Database>().inner().store().unwrap()
}

fn add_book(app: &TestApp, title: &str) -> String {
    let book = new_book(title);
    assert_eq!(store(app).library.add_book(&book).unwrap(), Added::New);
    book.id
}

fn code(code: &str) -> Result<Value, Value> {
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

/// Drawn with the mouse, in the color of the board.
fn pen(drawn_at: i64) -> Value {
    json!({
        "id": new_id(), "tool": "pen", "color": null, "size": 4.0,
        "points": [10.5, -20.0, 30.0, 40.1], "pressures": null, "drawnAt": drawn_at,
    })
}

fn marker(drawn_at: i64) -> Value {
    let change = json!({ "tool": "marker", "color": "#facc15", "size": 20.0 });
    with(&pen(drawn_at), change)
}

fn card(body: &str) -> Value {
    json!({
        "id": new_id(), "kind": "text", "highlightId": null, "noteId": null, "groupId": null,
        "x": 10.5, "y": -20.0, "w": 240.0, "h": 120.0, "body": body, "color": null,
    })
}

impl Board {
    fn new(test: &str) -> Self {
        let dir = data_dir(&format!("canvas-strokes-{test}"));
        let app = TestApp::start(&dir);
        let book = add_book(&app, "Livro");
        Self { app, dir, book }
    }

    fn save_to(&self, book: &str, changes: Value) -> Result<Value, Value> {
        let none = json!({
            "nodes": [], "edges": [], "strokes": [],
            "removedNodes": [], "removedEdges": [], "removedStrokes": [],
        });
        let body = json!({ "bookId": book, "changes": with(&none, changes) });
        self.app.invoke("save_canvas", body)
    }

    fn save(&self, changes: Value) -> Result<Value, Value> {
        self.save_to(&self.book, changes)
    }

    fn get_of(&self, book: &str) -> Value {
        let body = json!({ "bookId": book });
        self.app.invoke("get_canvas", body).unwrap()
    }

    /// Null without any.
    fn strokes(&self) -> Value {
        self.get_of(&self.book)["strokes"].clone()
    }

    fn list(&self) -> Value {
        self.app.invoke("list_canvases", json!({})).unwrap()
    }

    fn remove_book(&self, keep_notes: bool) {
        let body = json!({ "bookId": self.book, "keepNotes": keep_notes });
        self.app.invoke("remove_book", body).unwrap();
    }
}

#[test]
fn strokes_are_still_there_after_restarting() {
    let board = Board::new("restart");
    let with_pressure = with(
        &pen(2),
        json!({ "color": "#1e2a3b", "pressures": [0.25, 1.0] }),
    );
    let strokes = json!([marker(1), with_pressure, pen(3)]);
    let nodes = json!([card("Capitu")]);
    let saved = json!({ "nodes": nodes, "strokes": strokes });
    board.save(saved).unwrap();

    let expected = json!({ "nodes": nodes, "edges": [], "strokes": strokes });
    assert_eq!(board.get_of(&board.book), expected);
    let Board { app, dir, book } = board;
    drop(app);
    let app = TestApp::start(&dir);
    let after = app.invoke("get_canvas", json!({ "bookId": book })).unwrap();
    assert_eq!(after, expected);
}

#[test]
fn a_save_changes_only_what_it_carries() {
    let board = Board::new("partial");
    let (first, second) = (pen(1), pen(2));
    board.save(json!({ "strokes": [first, second] })).unwrap();
    // A save from before there were strokes says nothing of them.
    let changes = json!({
        "nodes": [card("novo")], "edges": [], "removedNodes": [], "removedEdges": [],
    });
    let body = json!({ "bookId": board.book, "changes": changes });
    board.app.invoke("save_canvas", body).unwrap();
    assert_eq!(board.strokes(), json!([first, second]));

    let changed = with(&second, json!({ "color": "#ff0000", "size": 8.0 }));
    board.save(json!({ "strokes": [changed] })).unwrap();
    assert_eq!(board.strokes(), json!([first, changed]));

    board
        .save(json!({ "removedStrokes": [first["id"], new_id()] }))
        .unwrap();
    assert_eq!(board.strokes(), json!([changed]));
    let nodes = board.get_of(&board.book)["nodes"].clone();
    assert_eq!(nodes.as_array().unwrap().len(), 1);
}

/// Undoing an erased stroke saves it again: it goes back under what was drawn after it.
#[test]
fn a_stroke_that_comes_back_keeps_its_place() {
    let board = Board::new("order");
    let (first, second, third) = (pen(1), marker(2), pen(3));
    let all = json!([first, second, third]);
    board.save(json!({ "strokes": all })).unwrap();
    board
        .save(json!({ "removedStrokes": [first["id"]] }))
        .unwrap();
    assert_eq!(board.strokes(), json!([second, third]));
    board.save(json!({ "strokes": [first] })).unwrap();
    assert_eq!(board.strokes(), all);
}

#[test]
fn a_bad_stroke_undoes_the_whole_save() {
    let board = Board::new("atomic");
    let kept = pen(1);
    board.save(json!({ "strokes": [kept] })).unwrap();
    let bad = with(&pen(2), json!({ "size": 0.0 }));
    let refused = board.save(json!({
        "nodes": [card("a")], "strokes": [pen(3), bad], "removedStrokes": [kept["id"]],
    }));
    assert_eq!(refused, code("invalid_value"));
    let expected = json!({ "nodes": [], "edges": [], "strokes": [kept] });
    assert_eq!(board.get_of(&board.book), expected);
}

#[test]
fn bad_strokes_are_refused() {
    let board = Board::new("bad");
    let long = vec![1.0; 2_001 * 2];
    for (change, expected) in [
        (json!({ "id": "../x" }), "invalid_value"),
        (json!({ "tool": "eraser" }), "invalid_value"),
        (json!({ "size": 0.5 }), "invalid_value"),
        (json!({ "size": 101.0 }), "invalid_value"),
        (json!({ "points": [] }), "invalid_value"),
        (json!({ "points": [1.0, 2.0, 3.0] }), "invalid_value"),
        (json!({ "points": [1.0, 1_000_001.0] }), "invalid_value"),
        (json!({ "points": long }), "invalid_value"),
        (json!({ "pressures": [0.5] }), "invalid_value"),
        (json!({ "pressures": [0.5, 1.5] }), "invalid_value"),
        (json!({ "drawnAt": -1 }), "invalid_value"),
        (json!({ "color": "yellow" }), "invalid_color"),
        (
            json!({ "color": "url(https://example.com)" }),
            "invalid_color",
        ),
        (json!({ "tool": "marker" }), "invalid_color"),
    ] {
        let stroke = with(&pen(1), change.clone());
        let refused = board.save(json!({ "strokes": [stroke] }));
        let name: String = change.to_string().chars().take(60).collect();
        assert_eq!(refused, code(expected), "{name}");
    }
    let removed = board.save(json!({ "removedStrokes": ["../x"] }));
    assert_eq!(removed, code("invalid_value"));
    assert_eq!(board.strokes(), Value::Null);
}

#[test]
fn points_are_kept_as_fine_as_they_show() {
    let board = Board::new("round");
    let fine = with(
        &pen(1),
        json!({ "points": [10.123_456, -20.987_654], "pressures": [0.123_456] }),
    );
    board.save(json!({ "strokes": [fine] })).unwrap();
    let rounded = json!({ "points": [10.1, -21.0], "pressures": [0.12] });
    assert_eq!(board.strokes(), json!([with(&fine, rounded)]));
}

#[test]
fn nothing_crosses_from_one_book_to_another() {
    let board = Board::new("cross");
    let other = add_book(&board.app, "Outro");
    let theirs = pen(1);
    board
        .save_to(&other, json!({ "strokes": [theirs] }))
        .unwrap();

    let taken = with(&theirs, json!({ "size": 9.0 }));
    let refused = board.save(json!({ "strokes": [taken] }));
    assert_eq!(refused, code("not_found"));
    board
        .save(json!({ "removedStrokes": [theirs["id"]] }))
        .unwrap();
    assert_eq!(board.strokes(), Value::Null);
    assert_eq!(board.get_of(&other)["strokes"], json!([theirs]));
}

#[test]
fn a_board_does_not_grow_past_its_limit_of_strokes() {
    let board = Board::new("full");
    let strokes: Vec<Value> = (0..2_000).map(pen).collect();
    board.save(json!({ "strokes": strokes })).unwrap();
    let one_more = json!({ "strokes": [pen(3_000)] });
    assert_eq!(board.save(one_more.clone()), code("canvas_full"));
    // Changing one that is there is not one more.
    let changed = with(&strokes[0], json!({ "size": 8.0 }));
    board.save(json!({ "strokes": [changed] })).unwrap();
    board
        .save(json!({ "removedStrokes": [strokes[1]["id"]] }))
        .unwrap();
    board.save(one_more).unwrap();

    let empty = add_book(&board.app, "Outro");
    let too_many: Vec<Value> = (0..2_001).map(pen).collect();
    let refused = board.save_to(&empty, json!({ "strokes": too_many }));
    assert_eq!(refused, code("canvas_full"));
}

#[test]
fn a_board_does_not_grow_past_its_limit_of_points() {
    let board = Board::new("points");
    let long = vec![1.0; 2_000 * 2];
    let strokes: Vec<Value> = (0..100)
        .map(|at| with(&pen(at), json!({ "points": long })))
        .collect();
    board.save(json!({ "strokes": strokes })).unwrap();
    let dot = json!({ "strokes": [with(&pen(200), json!({ "points": [1.0, 1.0] }))] });
    assert_eq!(board.save(dot.clone()), code("canvas_full"));
    // The same stroke, now shorter, makes room.
    let shorter = with(&strokes[0], json!({ "points": long[2..] }));
    board.save(json!({ "strokes": [shorter] })).unwrap();
    board.save(dot).unwrap();
}

#[test]
fn a_board_with_only_a_drawing_is_on_the_list() {
    let board = Board::new("list");
    let other = add_book(&board.app, "Outro");
    let stroke = pen(1);
    board.save(json!({ "strokes": [stroke, pen(2)] })).unwrap();
    board
        .save_to(
            &other,
            json!({ "nodes": [card("a"), card("b")], "strokes": [pen(1), pen(2), pen(3)] }),
        )
        .unwrap();

    let listed = board.list();
    let listed = listed.as_array().unwrap();
    assert_eq!(listed.len(), 2);
    for (book, cards) in [(&board.book, 0), (&other, 2)] {
        let found = listed.iter().find(|canvas| canvas["bookId"] == **book);
        let canvas = found.expect("the book is on the list");
        // A stroke is not a card, and does not count one twice.
        assert_eq!(canvas["cards"], json!(cards));
        assert!(canvas["updatedAt"].as_i64().unwrap() > 0);
    }
}

#[test]
fn an_erased_drawing_leaves_the_list() {
    let board = Board::new("list-erased");
    let stroke = pen(1);
    board.save(json!({ "strokes": [stroke] })).unwrap();
    assert_eq!(board.list().as_array().unwrap().len(), 1);
    board
        .save(json!({ "removedStrokes": [stroke["id"]] }))
        .unwrap();
    assert_eq!(board.list(), json!([]));
}

#[test]
fn the_drawing_goes_and_stays_with_its_book() {
    let board = Board::new("remove");
    let strokes = json!([pen(1), marker(2)]);
    board.save(json!({ "strokes": strokes })).unwrap();
    board.remove_book(true);
    assert_eq!(board.list(), json!([]));
    let again = store(&board.app).library.add_book(&new_book("Livro"));
    assert_eq!(again.unwrap(), Added::Restored(board.book.clone()));
    assert_eq!(board.strokes(), strokes);

    board.remove_book(false);
    let conn = rusqlite::Connection::open(board.dir.join("readyomu.db")).unwrap();
    let left = conn.query_row("SELECT count(*) FROM canvas_strokes", [], |row| {
        row.get::<_, u32>(0)
    });
    assert_eq!(left.unwrap(), 0);
}
