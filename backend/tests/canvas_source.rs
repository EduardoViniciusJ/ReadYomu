//! Who made a card of the canvas and who placed it (T40), through the commands the window
//! calls. The window cannot rewrite who made a card, and what the user moves is theirs.

mod common;

use std::path::PathBuf;

use common::{TestApp, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Database, NewBook, new_id};
use serde_json::{Value, json};
use tauri::Manager;

struct Board {
    app: TestApp,
    dir: PathBuf,
    book: String,
}

/// `base` with the fields of `change` in place of its own.
fn with(base: &Value, change: Value) -> Value {
    let mut changed = base.clone();
    for (key, value) in change.as_object().unwrap() {
        changed[key] = value.clone();
    }
    changed
}

fn card(change: Value) -> Value {
    let base = json!({
        "id": new_id(), "kind": "text", "highlightId": null, "noteId": null, "groupId": null,
        "x": 10.0, "y": 20.0, "w": 260.0, "h": 120.0, "body": "Capitu", "color": null,
    });
    with(&base, change)
}

impl Board {
    fn new(test: &str) -> Self {
        let dir = data_dir(&format!("canvas-source-{test}"));
        let app = TestApp::start(&dir);
        let id = new_id();
        let book = NewBook {
            id: id.clone(),
            file_hash: "hash".into(),
            format: BookFormat::Epub,
            title: "Livro".into(),
            author: None,
            language: None,
            page_count: None,
            has_cover: false,
            needs_ocr: false,
        };
        let database = app.0.state::<Database>();
        database.store().unwrap().library.add_book(&book).unwrap();
        Self { app, dir, book: id }
    }

    fn try_save(&self, changes: Value) -> Result<Value, Value> {
        let none = json!({ "nodes": [], "edges": [], "removedNodes": [], "removedEdges": [] });
        let body = json!({ "bookId": self.book, "changes": with(&none, changes) });
        self.app.invoke("save_canvas", body)
    }

    fn save(&self, card: &Value) {
        let saved = self.try_save(json!({ "nodes": [card] }));
        assert_eq!(saved, Ok(Value::Null), "{card}");
    }

    /// A card as the AI leaves it.
    fn ai_card(&self) -> Value {
        let card = card(json!({}));
        self.save(&card);
        let sql = "UPDATE canvas_nodes SET source = 'ai', ai_place = json_array(x, y, w, h)
             WHERE id = ?1";
        let id = card["id"].as_str().unwrap();
        let conn = rusqlite::Connection::open(self.dir.join("readyomu.db")).unwrap();
        assert_eq!(conn.execute(sql, [id]).expect("the columns are there"), 1);
        card
    }

    /// As the window gets it.
    fn shown(&self, card: &Value) -> Value {
        let canvas = self
            .app
            .invoke("get_canvas", json!({ "bookId": self.book }));
        let nodes = canvas.unwrap()["nodes"].as_array().unwrap().clone();
        let found = nodes.into_iter().find(|node| node["id"] == card["id"]);
        found.expect("the card is there")
    }

    fn placed_by(&self, card: &Value) -> String {
        let conn = rusqlite::Connection::open(self.dir.join("readyomu.db")).unwrap();
        let sql = "SELECT iif(ai_place = json_array(x, y, w, h) AND group_id IS NULL, 'ai', 'user')
             FROM canvas_nodes WHERE id = ?1";
        let id = card["id"].as_str().unwrap();
        let placed = conn.query_row(sql, [id], |row| row.get(0));
        placed.expect("the column is there")
    }
}

#[test]
fn the_window_sees_which_cards_are_of_the_ai() {
    let board = Board::new("shown");
    let (mine, of_ai) = (card(json!({})), board.ai_card());
    board.save(&mine);
    assert_eq!(board.shown(&of_ai)["source"], "ai");
    // Missing: the user.
    assert_eq!(board.shown(&mine).get("source"), None);
    assert_eq!(board.placed_by(&mine), "user");
}

#[test]
fn saving_a_card_does_not_change_who_made_it() {
    let board = Board::new("kept");
    let (mine, of_ai) = (card(json!({})), board.ai_card());
    board.save(&mine);
    board.save(&with(&mine, json!({ "source": "ai", "body": "a" })));
    board.save(&with(&of_ai, json!({ "source": "user", "body": "b" })));
    assert_eq!(board.shown(&mine).get("source"), None);
    assert_eq!(board.shown(&of_ai)["source"], "ai");
    assert_eq!(board.shown(&of_ai)["body"], "b");
    board.save(&of_ai);
    assert_eq!(board.shown(&of_ai)["source"], "ai");
}

#[test]
fn an_unknown_source_is_refused() {
    let board = Board::new("unknown");
    let saved = board.try_save(json!({ "nodes": [card(json!({ "source": "robot" }))] }));
    assert_eq!(saved, Err(json!({ "code": "invalid_value" })));
}

#[test]
fn a_card_the_user_moves_resizes_or_groups_is_placed_by_the_user() {
    let board = Board::new("placed");
    let group = card(json!({ "kind": "group", "w": 600.0, "h": 400.0 }));
    board.save(&group);
    for change in [
        json!({ "x": 11.0 }),
        json!({ "y": -20.0 }),
        json!({ "w": 300.0 }),
        json!({ "h": 200.0 }),
        json!({ "groupId": group["id"] }),
    ] {
        let of_ai = board.ai_card();
        // What is not its place does not count.
        board.save(&with(&of_ai, json!({ "body": "a", "color": "green" })));
        assert_eq!(board.placed_by(&of_ai), "ai", "{change}");
        board.save(&with(&of_ai, change.clone()));
        assert_eq!(board.placed_by(&of_ai), "user", "{change}");
        // Back to where the AI had put it, such as with an undo, it is of the AI again.
        board.save(&of_ai);
        assert_eq!(board.placed_by(&of_ai), "ai", "{change}");
    }
}

/// The user deleted a card of the AI and undid it.
#[test]
fn a_card_of_the_ai_that_comes_back_is_still_of_the_ai() {
    let board = Board::new("back");
    let of_ai = board.ai_card();
    let shown = board.shown(&of_ai);
    let removed = board.try_save(json!({ "removedNodes": [of_ai["id"]] }));
    assert_eq!(removed, Ok(Value::Null));
    board.save(&shown);
    assert_eq!(board.shown(&of_ai)["source"], "ai");
    assert_eq!(board.placed_by(&of_ai), "ai");
}
