//! The user undoes what the AI changed (T66): the AI edits through its channel, as a
//! sidecar does, and the window lists and undoes with its commands.

mod common;

use std::path::PathBuf;

use common::{TestApp, bridge, data_dir};
use readyomu_domain::{BookFormat, HighlightAnchor, HighlightColor, Location};
use readyomu_lib::store::{Database, NewBook, Passage, Store, new_id};
use serde_json::{Value, json};
use tauri::Manager;

/// UTF-16 units of the longest note.
const MAX_NOTE: usize = 10_000;
/// Accents, an emoji, line breaks and spaces at both ends.
const EXACT: &str = "  Olhos de ressaca? 👁️\n\n\tção ";

struct Setup {
    app: TestApp,
    dir: PathBuf,
    book: String,
}

/// A running app with an open book.
fn setup(test: &str) -> Setup {
    let dir = data_dir(&format!("ai-undo-{test}"));
    let app = TestApp::start(&dir);
    let book = NewBook {
        id: new_id(),
        file_hash: "h1".into(),
        format: BookFormat::Epub,
        title: "Dom Casmurro".into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    let setup = Setup {
        app,
        dir,
        book: book.id.clone(),
    };
    setup.store(|store| store.library.add_book(&book).unwrap());
    let open = json!({ "bookId": setup.book });
    setup.app.invoke("open_book", open).unwrap();
    setup
}

impl Setup {
    fn store<T>(&self, with: impl FnOnce(&Store) -> T) -> T {
        with(self.app.0.state::<Database>().store().unwrap())
    }

    /// A note of the user.
    fn note(&self, body: &str) -> String {
        self.store(|store| store.library.add_note(&self.book, None, body).unwrap())
    }

    /// A yellow highlight of the user.
    fn highlight(&self, note: Option<&str>) -> String {
        let passage = Passage {
            location: Location::default(),
            anchor: HighlightAnchor::Epub {
                cfi: "epubcfi(/6/4!/4/2/1:18)".into(),
            },
            quote: "Capitu".into(),
            prefix: String::new(),
            suffix: String::new(),
        };
        let yellow = HighlightColor::Yellow;
        self.store(|store| {
            let added = store
                .library
                .add_highlight(&self.book, &passage, yellow, note);
            added.unwrap()
        })
    }

    /// The AI calls a tool; the error is its stable code.
    fn ai(&self, tool: &str, args: Value) -> Result<Value, String> {
        bridge::call(&bridge::connection(&self.dir), tool, args)
    }

    fn ai_note(&self, id: &str, body: &str) -> Value {
        let args = json!({ "book_id": self.book, "id": id, "body": body });
        self.ai("edit_note", args).unwrap()
    }

    fn ai_highlight(&self, id: &str, color: Value, note: Value) -> Value {
        let args = json!({ "book_id": self.book, "id": id, "color": color, "note": note });
        self.ai("edit_highlight", args).unwrap()
    }

    /// The only item that a command lists, as the window gets it.
    fn listed(&self, command: &str) -> Value {
        let listed = self.app.invoke(command, json!({ "bookId": self.book }));
        let mut listed = listed.unwrap().as_array().unwrap().clone();
        assert_eq!(listed.len(), 1);
        listed.remove(0)
    }

    /// A click on Undo, before any question.
    fn undo(&self, command: &str, id: &str, edit: &Value) -> Result<Value, Value> {
        let body = json!({ "id": id, "editId": edit, "confirmed": false });
        self.app.invoke(command, body)
    }

    /// The user read that their change is lost, and said yes.
    fn undo_anyway(&self, command: &str, id: &str, edit: &Value) -> Result<Value, Value> {
        let body = json!({ "id": id, "editId": edit, "confirmed": true });
        self.app.invoke(command, body)
    }

    /// A change of the user, in the window.
    fn change(&self, command: &str, body: Value) {
        self.app.invoke(command, body).unwrap();
    }
}

/// The edit of the AI in a listed item, without its id.
fn edit_of(item: &Value) -> Value {
    let mut edit = item["aiEdit"].clone();
    let id = edit.as_object_mut().and_then(|edit| edit.remove("id"));
    assert!(id.is_some_and(|id| id.is_i64()), "{item}");
    edit
}

fn outdated() -> Result<Value, Value> {
    Err(json!({ "code": "ai_edit_outdated" }))
}

// --- What the window sees ---

#[test]
fn a_note_the_ai_edited_tells_what_comes_back() {
    let setup = setup("note");
    let id = setup.note(EXACT);
    assert_eq!(setup.listed("list_notes").get("aiEdit"), None);
    setup.ai_note(&id, "resumo");
    let note = setup.listed("list_notes");
    assert_eq!(note["body"], "resumo");
    let edit = json!({ "changedSince": false, "oldText": EXACT });
    assert_eq!(edit_of(&note), edit, "no color: a note has none");
}

/// What the edit did not change is not there; a note that did not exist is `null`.
#[test]
fn a_highlight_the_ai_edited_tells_only_what_changed() {
    let setup = setup("highlight");
    let id = setup.highlight(None);
    assert_eq!(setup.listed("list_highlights").get("aiEdit"), None);
    setup.ai_highlight(&id, json!("blue"), Value::Null);
    let edit = json!({ "changedSince": false, "oldColor": "yellow" });
    assert_eq!(edit_of(&setup.listed("list_highlights")), edit);
    setup.ai_highlight(&id, Value::Null, json!("ia"));
    let edit = json!({ "changedSince": false, "oldText": null });
    assert_eq!(edit_of(&setup.listed("list_highlights")), edit);
}

#[test]
fn a_change_of_the_user_since_the_edit_is_told() {
    let setup = setup("since");
    let (note, highlight) = (setup.note("a"), setup.highlight(Some("b")));
    setup.ai_note(&note, "ia");
    setup.ai_highlight(&highlight, json!("blue"), Value::Null);
    let since = |command| edit_of(&setup.listed(command))["changedSince"].clone();

    let mine = json!({ "id": note, "body": "minha" });
    setup.app.invoke("edit_note", mine).unwrap();
    assert_eq!(since("list_notes"), true);

    // The AI changed only the color: a new note is not lost with the undo.
    let mine = json!({ "id": highlight, "note": "minha" });
    setup.app.invoke("set_highlight_note", mine).unwrap();
    assert_eq!(since("list_highlights"), false);
    let mine = json!({ "id": highlight, "color": "pink" });
    setup.app.invoke("set_highlight_color", mine).unwrap();
    assert_eq!(since("list_highlights"), true);
}

/// A highlight that moves is still edited by the AI.
#[test]
fn a_moved_highlight_keeps_its_edit() {
    let setup = setup("moved");
    let id = setup.highlight(None);
    setup.ai_highlight(&id, json!("blue"), Value::Null);
    let place = json!({
        "segment": 1, "offset": 2, "anchor": { "cfi": "epubcfi(/6/6!/4/2/1:2)" },
        "quote": "Capitu", "prefix": "", "suffix": "",
    });
    let body = json!({ "id": id, "place": place });
    let moved = setup.app.invoke("move_highlight", body).unwrap();
    assert_eq!(moved["segment"], 1);
    assert_eq!(edit_of(&moved)["oldColor"], "yellow");
}

// --- Undoing ---

#[test]
fn undoing_gives_the_note_back_one_edit_at_a_time() {
    let setup = setup("undo-note");
    let id = setup.note(EXACT);
    setup.ai_note(&id, "um");
    setup.ai_note(&id, "dois");
    let last = setup.listed("list_notes")["aiEdit"]["id"].clone();
    let undone = setup.undo("undo_note_edit", &id, &last).unwrap();
    assert_eq!(undone["body"], "um");
    assert_eq!(edit_of(&undone)["oldText"], EXACT);
    // A second click on the same button.
    assert_eq!(setup.undo("undo_note_edit", &id, &last), outdated());
    assert_eq!(setup.listed("list_notes"), undone);

    let first = &undone["aiEdit"]["id"];
    let undone = setup.undo("undo_note_edit", &id, first).unwrap();
    assert_eq!(undone["body"], EXACT);
    assert_eq!(undone.get("aiEdit"), None, "nothing left to undo");
    assert_eq!(setup.listed("list_notes"), undone);
}

#[test]
fn undoing_gives_the_highlight_back() {
    let setup = setup("undo-highlight");
    let id = setup.highlight(None);
    setup.ai_highlight(&id, json!("blue"), json!("ia"));
    let edit = setup.listed("list_highlights")["aiEdit"]["id"].clone();
    let undone = setup.undo("undo_highlight_edit", &id, &edit).unwrap();
    assert_eq!(
        (&undone["color"], &undone["note"]),
        (&json!("yellow"), &Value::Null)
    );
    assert_eq!(undone.get("aiEdit"), None);
    assert_eq!(setup.listed("list_highlights"), undone);
    let again = setup.undo("undo_highlight_edit", &id, &edit);
    assert_eq!(again, outdated());
}

/// The AI edited again after the window listed: the click is for the edit on screen.
#[test]
fn an_edit_that_is_no_longer_the_last_is_not_undone() {
    let setup = setup("outdated");
    let id = setup.note("a");
    setup.ai_note(&id, "um");
    let seen = setup.listed("list_notes")["aiEdit"]["id"].clone();
    assert!(seen.is_i64(), "{seen}");
    setup.ai_note(&id, "dois");
    assert_eq!(setup.undo("undo_note_edit", &id, &seen), outdated());
    assert_eq!(setup.listed("list_notes")["body"], "dois");
}

// --- What the user changed since ---

fn changed() -> Result<Value, Value> {
    Err(json!({ "code": "ai_edit_changed" }))
}

/// The window may not know yet that the user changed it: Rust never loses it unasked.
#[test]
fn a_note_the_user_changed_since_is_undone_only_after_a_yes() {
    let setup = setup("changed-note");
    let id = setup.note("a");
    setup.ai_note(&id, "ia");
    let edit = setup.listed("list_notes")["aiEdit"]["id"].clone();
    setup.change("edit_note", json!({ "id": id, "body": EXACT }));
    let before = setup.listed("list_notes");
    assert_eq!(setup.undo("undo_note_edit", &id, &edit), changed());
    assert_eq!(setup.listed("list_notes"), before, "nothing changed");

    let undone = setup.undo_anyway("undo_note_edit", &id, &edit).unwrap();
    assert_eq!((&undone["body"], undone.get("aiEdit")), (&json!("a"), None));
}

/// Any of the two that the AI changed: the note, even one taken away, and the color.
#[test]
fn a_highlight_the_user_changed_since_is_undone_only_after_a_yes() {
    let setup = setup("changed-highlight");
    let id = setup.highlight(Some("a"));
    let undo = "undo_highlight_edit";
    for (command, body) in [
        ("set_highlight_note", json!({ "id": id, "note": "minha" })),
        ("set_highlight_note", json!({ "id": id, "note": null })),
        ("set_highlight_color", json!({ "id": id, "color": "pink" })),
    ] {
        setup.ai_highlight(&id, json!("blue"), json!("ia"));
        let edit = setup.listed("list_highlights")["aiEdit"]["id"].clone();
        setup.change(command, body.clone());
        let before = setup.listed("list_highlights");
        assert_eq!(setup.undo(undo, &id, &edit), changed(), "{body}");
        assert_eq!(setup.listed("list_highlights"), before, "{body}");
        let undone = setup.undo_anyway(undo, &id, &edit).unwrap();
        let now = (&undone["color"], &undone["note"]);
        assert_eq!(now, (&json!("yellow"), &json!("a")), "{body}");
    }
}

/// Nothing is lost, so nothing to ask: the AI did not touch the note, or the user put
/// back what the AI had written.
#[test]
fn a_change_that_the_undo_does_not_lose_needs_no_yes() {
    let setup = setup("changed-other");
    let id = setup.highlight(None);
    setup.ai_highlight(&id, json!("blue"), Value::Null);
    let edit = setup.listed("list_highlights")["aiEdit"]["id"].clone();
    setup.change("set_highlight_note", json!({ "id": id, "note": "minha" }));
    setup.change("set_highlight_color", json!({ "id": id, "color": "pink" }));
    setup.change("set_highlight_color", json!({ "id": id, "color": "blue" }));
    let undone = setup.undo("undo_highlight_edit", &id, &edit).unwrap();
    let now = (&undone["color"], &undone["note"]);
    assert_eq!(now, (&json!("yellow"), &json!("minha")));
}

/// A yes is for the edit of the question, not for one the AI made since.
#[test]
fn a_yes_does_not_undo_a_newer_edit() {
    let setup = setup("changed-outdated");
    let id = setup.note("a");
    setup.ai_note(&id, "ia");
    let asked = setup.listed("list_notes")["aiEdit"]["id"].clone();
    setup.change("edit_note", json!({ "id": id, "body": "minha" }));
    setup.ai_note(&id, "ia de novo");
    let undone = setup.undo_anyway("undo_note_edit", &id, &asked);
    assert_eq!(undone, outdated());
    assert_eq!(setup.listed("list_notes")["body"], "ia de novo");
}

// --- The AI ---

/// Refused all of it, so nothing to undo either.
#[test]
fn a_refused_edit_is_not_kept() {
    let setup = setup("refused");
    let (note, highlight) = (setup.note("a"), setup.highlight(Some("b")));
    let long = "x".repeat(MAX_NOTE + 1);
    for body in ["", long.as_str()] {
        let args = json!({ "book_id": setup.book, "id": note, "body": body });
        assert!(setup.ai("edit_note", args).is_err());
        let args = json!({ "book_id": setup.book, "id": highlight, "color": "blue", "note": body });
        assert!(setup.ai("edit_highlight", args).is_err());
    }
    assert_eq!(setup.listed("list_notes").get("aiEdit"), None);
    assert_eq!(setup.listed("list_highlights").get("aiEdit"), None);
    // One that is accepted is kept.
    setup.ai_note(&note, "ia");
    assert_eq!(edit_of(&setup.listed("list_notes"))["oldText"], "a");
}

/// The history is of the user: the AI neither sees it nor undoes anything.
#[test]
fn the_ai_has_no_way_to_the_history() {
    let setup = setup("ai");
    let (note, highlight) = (setup.note("segredo"), setup.highlight(None));
    setup.ai_note(&note, "ia");
    setup.ai_highlight(&highlight, json!("blue"), json!("ia"));
    for tool in ["list_notes", "list_highlights"] {
        let answer = setup.ai(tool, json!({})).unwrap().to_string();
        assert!(answer.contains("ia"), "{answer}");
        for hidden in ["segredo", "aiEdit", "oldText", "oldColor", "yellow"] {
            assert!(!answer.contains(hidden), "{tool}: {answer}");
        }
    }
    let edit = setup.listed("list_notes")["aiEdit"]["id"].clone();
    assert!(edit.is_i64(), "{edit}");
    for (tool, id) in [
        ("undo_note_edit", &note),
        ("undo_highlight_edit", &highlight),
    ] {
        let args = json!({ "book_id": setup.book, "id": id, "edit_id": edit });
        let refused = setup.ai(tool, args);
        assert_eq!(refused, Err("malformed_message".to_owned()));
    }
    assert_eq!(setup.listed("list_notes")["body"], "ia");
}
