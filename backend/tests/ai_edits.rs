//! The history of what the AI changed, in the database.

use std::{
    fs,
    path::{Path, PathBuf},
};

use readyomu_domain::{BookFormat, HighlightAnchor, HighlightColor, Location};
use readyomu_lib::store::{
    AiEdit, Annotations, Change, Library, NewBook, Passage, Store, StoreError, new_id,
};
use rusqlite::Connection;

/// Edits kept for each note or highlight.
const LIMIT: usize = 20;
/// Undoing more than this means that the history never ends: the test fails instead of
/// running forever.
const TOO_MANY: usize = LIMIT + 10;
/// Accents, an emoji, line breaks and spaces at both ends.
const EXACT: &str = "  Olhos de ressaca? 👁️\r\n\tção\n\n ";

/// Empty data folder of one test, inside `target/`. Never the user's folder.
fn data_dir(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("ai-edits-{test}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// A library with one book, and the id of the book.
fn library(dir: &Path) -> (Store, String) {
    let store = Store::open(dir).unwrap();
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
    store.library.add_book(&book).unwrap();
    (store, book.id)
}

fn add_note(library: &Library, book: &str, body: &str) -> String {
    library.add_note(book, None, body).unwrap()
}

/// A yellow highlight.
fn add_highlight(library: &Library, book: &str, note: Option<&str>) -> String {
    let passage = Passage {
        location: Location {
            segment: 1,
            offset: 4,
        },
        anchor: HighlightAnchor::Epub {
            cfi: "epubcfi(/6/4!/4/2,/1:4,/1:9)".into(),
        },
        quote: "Capitu".into(),
        prefix: String::new(),
        suffix: String::new(),
    };
    let added = library.add_highlight(book, &passage, HighlightColor::Yellow, note);
    added.unwrap()
}

fn note_edit(library: &Library, book: &str, id: &str) -> Option<AiEdit> {
    library.last_note_edits(book).unwrap().remove(id)
}

fn highlight_edit(library: &Library, book: &str, id: &str) -> Option<AiEdit> {
    library.last_highlight_edits(book).unwrap().remove(id)
}

/// Undoes the last edit of a note, which must have one, and gives the text now.
fn undo_note(library: &Library, book: &str, id: &str) -> String {
    let edit = note_edit(library, book, id).expect("an edit to undo");
    library.undo_note_edit(id, edit.id, false).unwrap();
    library.note(id).unwrap().body
}

/// The same for a highlight: its color and its note now.
fn undo_highlight(library: &Library, book: &str, id: &str) -> (HighlightColor, Option<String>) {
    let edit = highlight_edit(library, book, id).expect("an edit to undo");
    library.undo_highlight_edit(id, edit.id, false).unwrap();
    look(library, id)
}

fn look(library: &Library, id: &str) -> (HighlightColor, Option<String>) {
    let highlight = library.highlight(id).unwrap();
    (highlight.color, highlight.note)
}

fn text(old: Option<&str>, new: &str) -> Option<Change<Option<String>>> {
    Some(Change {
        old: old.map(str::to_owned),
        new: Some(new.to_owned()),
    })
}

fn code<T: std::fmt::Debug>(result: Result<T, StoreError>) -> &'static str {
    result.expect_err("must fail").code()
}

// --- Keeping ---

#[test]
fn an_edit_of_a_note_keeps_the_exact_text_from_before() {
    let (store, book) = library(&data_dir("note"));
    let library = &store.library;
    let (id, other) = (
        add_note(library, &book, EXACT),
        add_note(library, &book, "b"),
    );
    let before = library.ai_edit_note(&id, "resumo").unwrap();
    assert_eq!(before.body, EXACT);
    assert_eq!(library.note(&id).unwrap().body, "resumo");
    let edit = note_edit(library, &book, &id).expect("the edit is kept");
    assert_eq!((edit.text, edit.color), (text(Some(EXACT), "resumo"), None));
    assert_eq!(note_edit(library, &book, &other), None);
    assert!(library.last_highlight_edits(&book).unwrap().is_empty());
}

#[test]
fn an_edit_of_a_highlight_keeps_only_what_it_changed() {
    let (store, book) = library(&data_dir("highlight"));
    let library = &store.library;
    let id = add_highlight(library, &book, None);
    let blue = Some(HighlightColor::Blue);
    let before = library.ai_edit_highlight(&id, blue, None).unwrap();
    assert_eq!((before.color, before.note), (HighlightColor::Yellow, None));
    let edit = highlight_edit(library, &book, &id).expect("the color is kept");
    let color = Change {
        old: HighlightColor::Yellow,
        new: HighlightColor::Blue,
    };
    assert_eq!((edit.text, edit.color), (None, Some(color)));

    // The same color again: only the note changes.
    library.ai_edit_highlight(&id, blue, Some(EXACT)).unwrap();
    let edit = highlight_edit(library, &book, &id).expect("the note is kept");
    assert_eq!((edit.text, edit.color), (text(None, EXACT), None));
    assert!(library.last_note_edits(&book).unwrap().is_empty());
}

#[test]
fn an_edit_that_changes_nothing_is_not_kept() {
    let (store, book) = library(&data_dir("nothing"));
    let library = &store.library;
    let note = add_note(library, &book, "a");
    let highlight = add_highlight(library, &book, Some("b"));
    let yellow = Some(HighlightColor::Yellow);
    library.ai_edit_note(&note, "a").unwrap();
    library
        .ai_edit_highlight(&highlight, yellow, Some("b"))
        .unwrap();
    assert_eq!(note_edit(library, &book, &note), None);
    assert_eq!(highlight_edit(library, &book, &highlight), None);

    // After a real one, the last is still the real one.
    library.ai_edit_note(&note, "c").unwrap();
    let real = note_edit(library, &book, &note).expect("a real edit");
    library.ai_edit_note(&note, "c").unwrap();
    assert_eq!(note_edit(library, &book, &note), Some(real));
}

#[test]
fn what_does_not_exist_is_not_edited() {
    let (store, _) = library(&data_dir("missing"));
    let library = &store.library;
    let pink = Some(HighlightColor::Pink);
    assert_eq!(code(library.ai_edit_note("none", "a")), "not_found");
    let edited = library.ai_edit_highlight("none", pink, None);
    assert_eq!(code(edited), "not_found");
}

/// What the user does is not of the AI: there is nothing to undo.
#[test]
fn an_edit_of_the_user_is_not_kept() {
    let (store, book) = library(&data_dir("user"));
    let library = &store.library;
    let note = add_note(library, &book, "a");
    library.edit_note(&note, "mine").unwrap();
    assert_eq!(note_edit(library, &book, &note), None);
    library.ai_edit_note(&note, "of the AI").unwrap();
    library.edit_note(&note, "mine again").unwrap();
    let edit = note_edit(library, &book, &note).expect("the one of the AI");
    assert_eq!(edit.text, text(Some("mine"), "of the AI"));
}

// --- Undoing ---

#[test]
fn edits_are_undone_from_the_last_to_the_first_even_after_reopening() {
    let dir = data_dir("order");
    let (store, book) = library(&dir);
    let id = add_note(&store.library, &book, EXACT);
    for body in ["um", "dois", "três"] {
        store.library.ai_edit_note(&id, body).unwrap();
    }
    assert_eq!(undo_note(&store.library, &book, &id), "dois");
    drop(store);

    let store = Store::open(&dir).unwrap();
    let library = &store.library;
    assert_eq!(undo_note(library, &book, &id), "um");
    assert_eq!(undo_note(library, &book, &id), EXACT);
    assert_eq!(note_edit(library, &book, &id), None);
}

#[test]
fn undoing_the_color_leaves_the_note_the_user_wrote_since() {
    let (store, book) = library(&data_dir("color-alone"));
    let library = &store.library;
    let id = add_highlight(library, &book, None);
    let pink = Some(HighlightColor::Pink);
    library.ai_edit_highlight(&id, pink, None).unwrap();
    library.set_highlight_note(&id, Some("minha")).unwrap();
    let now = undo_highlight(library, &book, &id);
    assert_eq!(now, (HighlightColor::Yellow, Some("minha".into())));
}

#[test]
fn undoing_the_note_leaves_the_color_the_user_chose_since() {
    let (store, book) = library(&data_dir("note-alone"));
    let library = &store.library;
    let id = add_highlight(library, &book, Some(EXACT));
    library.ai_edit_highlight(&id, None, Some("ia")).unwrap();
    library
        .set_highlight_color(&id, HighlightColor::Green)
        .unwrap();
    let now = undo_highlight(library, &book, &id);
    assert_eq!(now, (HighlightColor::Green, Some(EXACT.into())));
}

#[test]
fn a_highlight_that_had_no_note_has_none_again() {
    let (store, book) = library(&data_dir("no-note"));
    let library = &store.library;
    let id = add_highlight(library, &book, None);
    let blue = Some(HighlightColor::Blue);
    library.ai_edit_highlight(&id, blue, Some("ia")).unwrap();
    let now = undo_highlight(library, &book, &id);
    assert_eq!(now, (HighlightColor::Yellow, None));
    assert_eq!(highlight_edit(library, &book, &id), None);
}

/// A late click must never undo another edit, nor one of another note.
#[test]
fn only_the_last_edit_can_be_undone() {
    let (store, book) = library(&data_dir("last"));
    let library = &store.library;
    let id = add_note(library, &book, "a");
    let other = add_note(library, &book, "x");
    library.ai_edit_note(&id, "b").unwrap();
    let first = note_edit(library, &book, &id).expect("the first edit").id;
    library.ai_edit_note(&id, "c").unwrap();
    let second = note_edit(library, &book, &id).expect("the second edit").id;
    library.ai_edit_note(&other, "y").unwrap();

    let outdated = "ai_edit_outdated";
    assert_eq!(code(library.undo_note_edit(&id, first, false)), outdated);
    assert_eq!(
        code(library.undo_note_edit(&other, second, false)),
        outdated
    );
    assert_eq!(
        code(library.undo_highlight_edit("none", second, false)),
        "not_found"
    );
    assert_eq!(
        code(library.undo_note_edit("none", second, false)),
        "not_found"
    );
    assert_eq!(library.note(&id).unwrap().body, "c");
    assert_eq!(library.note(&other).unwrap().body, "y");

    // Undone once, it is gone: its id does not come back with the next edit.
    library.undo_note_edit(&id, second, false).unwrap();
    library.ai_edit_note(&id, "d").unwrap();
    assert_eq!(code(library.undo_note_edit(&id, second, false)), outdated);
    assert_eq!(library.note(&id).unwrap().body, "d");
}

#[test]
fn a_highlight_undoes_only_its_last_edit() {
    let (store, book) = library(&data_dir("last-highlight"));
    let library = &store.library;
    let id = add_highlight(library, &book, None);
    let edit = |color| library.ai_edit_highlight(&id, Some(color), None).unwrap();
    edit(HighlightColor::Blue);
    let first = highlight_edit(library, &book, &id).expect("the first").id;
    edit(HighlightColor::Pink);
    let undone = library.undo_highlight_edit(&id, first, false);
    assert_eq!(code(undone), "ai_edit_outdated");
    assert_eq!(look(library, &id).0, HighlightColor::Pink);
}

// --- The limit ---

/// How many edits there are to undo, and the text after undoing them all.
fn undo_all(library: &Library, book: &str, id: &str) -> (usize, String) {
    let mut undone = 0;
    while note_edit(library, book, id).is_some() {
        undo_note(library, book, id);
        undone += 1;
        assert!(undone < TOO_MANY, "the history never ends");
    }
    (undone, library.note(id).unwrap().body)
}

#[test]
fn past_the_limit_the_text_from_before_the_ai_stays() {
    let (store, book) = library(&data_dir("limit"));
    let library = &store.library;
    let id = add_note(library, &book, EXACT);
    for turn in 1..=LIMIT + 5 {
        library.ai_edit_note(&id, &format!("v{turn}")).unwrap();
    }
    for turn in (7..=LIMIT + 4).rev() {
        assert_eq!(undo_note(library, &book, &id), format!("v{turn}"));
    }
    // The next one left is the one after those that went away.
    assert_eq!(undo_note(library, &book, &id), "v6");
    // It meets the first, which now ends where the last of them did.
    let first = note_edit(library, &book, &id).expect("the first edit");
    assert_eq!(first.text, text(Some(EXACT), "v6"));
    assert_eq!(undo_all(library, &book, &id), (1, EXACT.into()));
}

#[test]
fn exactly_the_limit_is_kept() {
    let (store, book) = library(&data_dir("exact-limit"));
    let library = &store.library;
    let notes = [LIMIT, LIMIT + 1].map(|edits| {
        let id = add_note(library, &book, "original");
        for turn in 1..=edits {
            library.ai_edit_note(&id, &format!("v{turn}")).unwrap();
        }
        undo_all(library, &book, &id)
    });
    assert_eq!(notes, [(); 2].map(|()| (LIMIT, "original".to_owned())));
}

/// The first edit changed only the color; the original note was in one that goes away.
#[test]
fn past_the_limit_a_highlight_keeps_its_original_color_and_note() {
    let (store, book) = library(&data_dir("limit-highlight"));
    let library = &store.library;
    let id = add_highlight(library, &book, Some(EXACT));
    let blue = Some(HighlightColor::Blue);
    library.ai_edit_highlight(&id, blue, None).unwrap();
    for turn in 1..=LIMIT + 5 {
        let note = format!("v{turn}");
        library.ai_edit_highlight(&id, None, Some(&note)).unwrap();
    }
    let mut undone = 0;
    while highlight_edit(library, &book, &id).is_some() {
        undo_highlight(library, &book, &id);
        undone += 1;
        assert!(undone < TOO_MANY, "the history never ends");
    }
    assert_eq!(undone, LIMIT);
    let original = (HighlightColor::Yellow, Some(EXACT.to_owned()));
    assert_eq!(look(library, &id), original);
}

// --- Deleting ---

fn kept(dir: &Path) -> u32 {
    let conn = Connection::open(dir.join("readyomu.db")).unwrap();
    let count = conn.query_row("SELECT count(*) FROM ai_edits", [], |row| row.get(0));
    count.expect("the table of the edits")
}

#[test]
fn deleting_a_note_or_a_highlight_deletes_its_history() {
    let dir = data_dir("delete");
    let (store, book) = library(&dir);
    let library = &store.library;
    let notes = ["a", "b"].map(|body| add_note(library, &book, body));
    let highlight = add_highlight(library, &book, None);
    for note in &notes {
        library.ai_edit_note(note, "ia").unwrap();
    }
    let edited = library.ai_edit_highlight(&highlight, None, Some("ia"));
    edited.unwrap();
    assert_eq!(library.last_note_edits(&book).unwrap().len(), 2);
    assert_eq!(kept(&dir), 3);
    library.delete_note(&notes[0]).unwrap();
    assert_eq!(kept(&dir), 2);
    library.delete_highlight(&highlight).unwrap();
    assert_eq!(kept(&dir), 1);
    assert!(note_edit(library, &book, &notes[1]).is_some());
}

#[test]
fn a_removed_book_keeps_the_history_only_with_its_annotations() {
    let dir = data_dir("remove");
    let (store, book) = library(&dir);
    let id = add_note(&store.library, &book, "a");
    store.library.ai_edit_note(&id, "ia").unwrap();
    assert!(note_edit(&store.library, &book, &id).is_some());
    store.remove_book(&book, Annotations::Keep).unwrap();
    assert_eq!(kept(&dir), 1);
    store.remove_book(&book, Annotations::Delete).unwrap();
    assert_eq!(kept(&dir), 0);
}
