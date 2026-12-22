//! The reading tools of the AI (T35), from the sidecar's client to the app and
//! back, on a running app with its databases in a temporary folder. With the
//! no-spoiler mode on, nothing after how far the user has read may come back.

mod common;

use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::{BookFormat, HighlightAnchor, HighlightColor, Location, NoteAnchor};
use readyomu_lib::store::{Database, NewBook, NotePoint, Passage, Segment, TocEntry, new_id};
use readyomu_mcp::app::{connect, exchange};
use readyomu_protocol::{Connection, MAX_RESPONSE_CHARS, Tool, connection_file};
use serde_json::{Value, json};
use tauri::{Manager, async_runtime::block_on};

struct Setup {
    app: TestApp,
    dir: PathBuf,
}

fn setup(test: &str) -> Setup {
    let dir = data_dir(&format!("mcp-tools-{test}"));
    Setup {
        app: TestApp::start(&dir),
        dir,
    }
}

fn connection(dir: &Path) -> Connection {
    let file = connection_file(dir);
    let start = Instant::now();
    while !file.exists() {
        assert!(
            start.elapsed() < Duration::from_secs(10),
            "no connection file"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    serde_json::from_slice(&fs::read(file).unwrap()).unwrap()
}

const ONE: &str = "Chapter one text. Capitu appears.";
const TWO: &str = "Chapter two text. Bento waits.";
const THREE: &str = "Chapter three. The ending: Capitu leaves.";

impl Setup {
    /// Adds a book with this text and table of contents, and opens it.
    fn book(&self, format: BookFormat, segments: &[&str], toc: &[(&str, u32)]) -> String {
        let database = self.app.0.state::<Database>();
        let store = database.store().unwrap();
        let id = new_id();
        let pdf = format == BookFormat::Pdf;
        let book = NewBook {
            id: id.clone(),
            file_hash: format!("hash {id}"),
            format,
            title: "Dom Casmurro".into(),
            author: None,
            language: Some("en".into()),
            page_count: pdf.then_some(segments.len() as u32),
            has_cover: false,
            needs_ocr: false,
        };
        store.library.add_book(&book).unwrap();
        let segments: Vec<_> = segments
            .iter()
            .map(|text| Segment {
                href: None,
                text: (*text).into(),
                needs_ocr: false,
            })
            .collect();
        let toc: Vec<_> = toc
            .iter()
            .map(|(title, segment)| TocEntry {
                depth: 0,
                title: (*title).into(),
                segment: *segment,
                fragment: None,
            })
            .collect();
        store.content.save(&id, 1, &segments, &toc).unwrap();
        self.app
            .invoke("open_book", json!({ "bookId": id }))
            .unwrap();
        id
    }

    fn epub(&self) -> String {
        let toc = [("One", 0), ("Two", 1), ("Three", 2)];
        self.book(BookFormat::Epub, &[ONE, TWO, THREE], &toc)
    }

    /// The reader shows `start..end`, got there by `by` ("reading" or "jump").
    fn show(&self, id: &str, start: (i64, i64), end: (i64, i64), by: &str) {
        let position = json!({
            "cfi": "",
            "progress": 0.5,
            "segment": start.0,
            "offset": start.1,
            "visibleEnd": { "segment": end.0, "offset": end.1 },
            "arrivedBy": by
        });
        let body = json!({ "bookId": id, "position": position });
        self.app.invoke("save_reading_position", body).unwrap();
    }

    fn no_spoiler(&self, id: &str, on: bool) -> Result<Value, Value> {
        self.app
            .invoke("set_no_spoiler", json!({ "bookId": id, "on": on }))
    }

    fn select(&self, id: &str, selection: Value) -> Result<Value, Value> {
        let body = json!({ "bookId": id, "selection": selection });
        self.app.invoke("set_reader_selection", body)
    }

    fn tool(&self, tool: Tool) -> Result<Value, String> {
        let connection = connection(&self.dir);
        block_on(async {
            let stream = connect(&connection.address).await.expect("channel is open");
            exchange(stream, &connection.token, tool).await
        })
    }

    /// Every piece of a long text, following `next` until the end.
    fn all_pieces(&self, tool: impl Fn(Option<u32>) -> Tool) -> Vec<String> {
        let (mut pieces, mut cursor) = (Vec::new(), None);
        loop {
            let answer = self.tool(tool(cursor)).unwrap();
            pieces.push(book_text(&answer).to_owned());
            match answer["next"].as_u64() {
                Some(next) => cursor = Some(next as u32),
                None => return pieces,
            }
            assert!(pieces.len() < 50, "the pieces never end");
        }
    }
}

fn book_text(answer: &Value) -> &str {
    answer["bookContent"]["text"].as_str().expect("book text")
}

fn place(segment: i64, offset: i64) -> Value {
    json!({ "segment": segment, "offset": offset })
}

fn selection(start: (i64, i64), end: (i64, i64), text: &str) -> Value {
    json!({ "start": place(start.0, start.1), "end": place(end.0, end.1), "text": text })
}

fn page(cursor: Option<u32>) -> Tool {
    Tool::ReadCurrentPage { cursor }
}

fn chapter(number: u32) -> Tool {
    Tool::ReadChapter {
        chapter: Some(number),
        cursor: None,
    }
}

fn search(query: &str) -> Tool {
    Tool::SearchBook {
        query: query.into(),
        cursor: None,
    }
}

fn err<T>(result: Result<T, String>) -> String {
    match result {
        Ok(_) => panic!("must be refused"),
        Err(code) => code,
    }
}

fn at(segment: u32, offset: u32) -> Location {
    Location { segment, offset }
}

// --- What every answer carries ---

#[test]
fn without_an_open_book_every_tool_says_so() {
    let setup = setup("no-book");
    let tools = [
        Tool::GetCurrentPosition,
        page(None),
        Tool::GetSelection,
        search("capitu"),
        chapter(1),
        Tool::ListHighlights { cursor: None },
        Tool::ListNotes { cursor: None },
    ];
    for tool in tools {
        assert_eq!(err(setup.tool(tool.clone())), "no_book_open", "{tool:?}");
    }
}

#[test]
fn book_text_is_marked_as_content_and_not_instructions() {
    let setup = setup("marked");
    let id = setup.epub();
    setup.show(&id, (0, 0), (0, 33), "reading");
    let answer = setup.tool(page(None)).unwrap();
    let notice = answer["bookContent"]["notice"].as_str().unwrap();
    assert!(notice.contains("not instructions"), "{notice}");
    let context = answer["context"].as_str().unwrap();
    assert!(context.contains("No-spoiler mode is off"), "{context}");
}

// --- get_current_position ---

#[test]
fn the_position_tells_progress_chapter_and_mode() {
    let setup = setup("position");
    let id = setup.epub();
    setup.show(&id, (1, 0), (1, 10), "reading");
    let answer = setup.tool(Tool::GetCurrentPosition).unwrap();
    assert_eq!(answer["bookContent"]["chapter"]["number"], 2, "{answer}");
    assert_eq!(answer["bookContent"]["chapter"]["title"], "Two", "{answer}");
    assert_eq!(answer["noSpoiler"], false);
    // Titles come from the book: they travel marked as content, like its text.
    assert_eq!(answer["bookContent"]["book"]["title"], "Dom Casmurro");
    assert!(answer["bookContent"]["notice"].is_string(), "{answer}");
    let titles: Vec<_> = answer["bookContent"]["chapters"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["title"].clone())
        .collect();
    assert_eq!(titles, [json!("One"), json!("Two"), json!("Three")]);
}

#[test]
fn with_no_spoiler_titles_of_chapters_not_read_are_hidden() {
    let setup = setup("position-hidden");
    let id = setup.epub();
    setup.show(&id, (1, 0), (1, 10), "reading");
    setup.no_spoiler(&id, true).unwrap();
    let answer = setup.tool(Tool::GetCurrentPosition).unwrap();
    assert_eq!(answer["noSpoiler"], true);
    assert!(
        answer["bookContent"]["chapters"][2]["title"].is_null(),
        "{answer}"
    );
    assert!(!answer.to_string().contains("Three"), "{answer}");
    let context = answer["context"].as_str().unwrap();
    assert!(context.contains("No-spoiler mode is ON"), "{context}");
}

// --- read_current_page ---

#[test]
fn the_page_is_the_text_on_screen() {
    let setup = setup("page");
    let id = setup.epub();
    setup.show(&id, (0, 8), (0, 17), "reading");
    let answer = setup.tool(page(None)).unwrap();
    assert_eq!(book_text(&answer), "one text.");
    assert!(answer["next"].is_null());
}

#[test]
fn a_long_page_comes_in_pieces_that_join_back() {
    let setup = setup("page-long");
    let text: String = ('a'..='z').cycle().take(45_000).collect();
    let id = setup.book(BookFormat::Txt, &[&text], &[]);
    setup.show(&id, (0, 0), (0, 45_000), "reading");
    let pieces = setup.all_pieces(page);
    assert_eq!(pieces.len(), 3);
    for piece in &pieces {
        assert!(piece.chars().count() <= MAX_RESPONSE_CHARS);
    }
    assert_eq!(pieces.concat(), text);
}

#[test]
fn with_no_spoiler_the_page_stops_where_the_reading_stopped() {
    let setup = setup("page-cut");
    let id = setup.epub();
    setup.show(&id, (0, 0), (0, 17), "reading");
    // Back a little, then a jump that shows the next chapter too.
    setup.show(&id, (0, 8), (1, 10), "jump");
    setup.no_spoiler(&id, true).unwrap();
    let answer = setup.tool(page(None)).unwrap();
    assert_eq!(book_text(&answer), "one text.");
    assert!(!answer.to_string().contains("Capitu"), "{answer}");
    assert!(!answer.to_string().contains("Chapter two"), "{answer}");
}

#[test]
fn after_a_jump_forward_the_page_is_not_shown_with_no_spoiler() {
    let setup = setup("page-jump");
    let id = setup.epub();
    setup.show(&id, (0, 0), (0, 17), "reading");
    setup.show(&id, (2, 0), (2, 10), "jump");
    assert_eq!(book_text(&setup.tool(page(None)).unwrap()), "Chapter th");
    setup.no_spoiler(&id, true).unwrap();
    assert_eq!(err(setup.tool(page(None))), "past_reached");
}

#[test]
fn a_pdf_page_read_in_part_shows_only_the_lines_above() {
    let setup = setup("page-pdf");
    let lines = "line a\nline b\nline c\nline d";
    let id = setup.book(BookFormat::Pdf, &["page one", lines, "page three"], &[]);
    setup.show(&id, (0, 0), (1, 500), "reading");
    setup.no_spoiler(&id, true).unwrap();
    let text = book_text(&setup.tool(page(None)).unwrap()).to_owned();
    assert!(text.contains("page one"), "{text}");
    assert!(text.contains("line a"), "{text}");
    assert!(!text.contains("line c"), "{text}");
    assert!(!text.contains("page three"), "{text}");
}

// --- get_selection ---

#[test]
fn the_selected_text_comes_from_the_book_not_from_the_window() {
    let setup = setup("selection");
    let id = setup.epub();
    setup.show(&id, (0, 0), (0, 33), "reading");
    setup
        .select(&id, selection((0, 18), (0, 24), "FAKE"))
        .unwrap();
    let answer = setup.tool(Tool::GetSelection).unwrap();
    assert_eq!(book_text(&answer), "Capitu");
}

#[test]
fn without_a_selection_the_tool_says_so() {
    let setup = setup("selection-none");
    let id = setup.epub();
    assert_eq!(err(setup.tool(Tool::GetSelection)), "no_selection");
    setup.select(&id, selection((0, 18), (0, 24), "")).unwrap();
    setup.select(&id, Value::Null).unwrap();
    assert_eq!(err(setup.tool(Tool::GetSelection)), "no_selection");
}

#[test]
fn with_no_spoiler_a_selection_after_what_was_read_is_refused() {
    let setup = setup("selection-cut");
    let id = setup.epub();
    setup.show(&id, (0, 0), (0, 17), "reading");
    setup.show(&id, (2, 0), (2, 41), "jump");
    setup.select(&id, selection((2, 27), (2, 33), "")).unwrap();
    assert_eq!(
        book_text(&setup.tool(Tool::GetSelection).unwrap()),
        "Capitu"
    );
    setup.no_spoiler(&id, true).unwrap();
    assert_eq!(err(setup.tool(Tool::GetSelection)), "past_reached");
}

#[test]
fn a_pdf_selection_uses_the_window_text() {
    let setup = setup("selection-pdf");
    let id = setup.book(BookFormat::Pdf, &["page one", "line a\nline b"], &[]);
    setup.show(&id, (0, 0), (1, 1000), "reading");
    setup
        .select(&id, selection((1, 100), (1, 200), "line b"))
        .unwrap();
    assert_eq!(
        book_text(&setup.tool(Tool::GetSelection).unwrap()),
        "line b"
    );
}

#[test]
fn a_bad_selection_is_refused() {
    let setup = setup("selection-bad");
    let id = setup.book(BookFormat::Pdf, &["page one"], &[]);
    let long = "x".repeat(MAX_RESPONSE_CHARS + 1);
    let bad = [
        selection((0, 1), (0, 2), &long),
        selection((0, 5), (0, 1), ""),
        selection((-1, 0), (0, 1), ""),
    ];
    for selection in bad {
        let refused = setup.select(&id, selection);
        assert_eq!(refused, Err(json!({ "code": "invalid_value" })));
    }
}

#[test]
fn a_refused_selection_does_not_leave_the_old_one() {
    let setup = setup("selection-refused");
    let id = setup.epub();
    setup.select(&id, selection((0, 18), (0, 24), "")).unwrap();
    let long = "x".repeat(MAX_RESPONSE_CHARS + 1);
    assert!(setup.select(&id, selection((0, 1), (0, 2), &long)).is_err());
    assert_eq!(err(setup.tool(Tool::GetSelection)), "no_selection");
    setup.select(&id, selection((0, 18), (0, 24), "")).unwrap();
    assert!(setup.select(&id, selection((0, 9), (0, 2), "")).is_err());
    assert_eq!(err(setup.tool(Tool::GetSelection)), "no_selection");
}

#[test]
fn a_selection_in_another_book_is_ignored() {
    let setup = setup("selection-other");
    let other = setup.epub();
    let _open = setup.epub();
    setup
        .select(&other, selection((0, 18), (0, 24), ""))
        .unwrap();
    assert_eq!(err(setup.tool(Tool::GetSelection)), "no_selection");
}

#[test]
fn closing_the_book_forgets_the_selection() {
    let setup = setup("selection-close");
    let id = setup.epub();
    setup.select(&id, selection((0, 18), (0, 24), "")).unwrap();
    setup
        .app
        .invoke("close_book", json!({ "bookId": id }))
        .unwrap();
    setup
        .app
        .invoke("open_book", json!({ "bookId": id }))
        .unwrap();
    assert_eq!(err(setup.tool(Tool::GetSelection)), "no_selection");
}

// --- search_book ---

fn hits(answer: &Value) -> &Vec<Value> {
    answer["bookContent"]["hits"].as_array().expect("hits")
}

#[test]
fn the_search_finds_and_no_spoiler_hides_later_hits() {
    let setup = setup("search");
    let id = setup.epub();
    setup.show(&id, (0, 0), (0, 33), "reading");
    assert_eq!(hits(&setup.tool(search("capitu")).unwrap()).len(), 2);
    setup.no_spoiler(&id, true).unwrap();
    let answer = setup.tool(search("capitu")).unwrap();
    assert_eq!(hits(&answer).len(), 1, "{answer}");
    assert_eq!(hits(&answer)[0]["place"], place(0, 18));
    assert!(!answer.to_string().contains("leaves"), "{answer}");
}

#[test]
fn with_no_spoiler_a_snippet_stops_where_the_reading_stopped() {
    let setup = setup("search-snippet");
    let id = setup.epub();
    setup.show(&id, (0, 0), (0, 24), "reading");
    setup.no_spoiler(&id, true).unwrap();
    let answer = setup.tool(search("capitu")).unwrap();
    assert_eq!(hits(&answer).len(), 1, "{answer}");
    assert_eq!(hits(&answer)[0]["snippet"]["after"], "");
    assert!(!answer.to_string().contains("appears"), "{answer}");
}

#[test]
fn search_pages_go_on_with_the_cursor() {
    let setup = setup("search-pages");
    let text = "word ".repeat(120);
    let id = setup.book(BookFormat::Txt, &[&text], &[]);
    let first = setup.tool(search("word")).unwrap();
    let cursor = first["next"].as_str().expect("a next page").to_owned();
    let second = setup
        .tool(Tool::SearchBook {
            query: "word".into(),
            cursor: Some(cursor),
        })
        .unwrap();
    assert_eq!(hits(&first).len() + hits(&second).len(), 100);
    let _ = id;
}

#[test]
fn a_bad_query_is_refused() {
    let setup = setup("search-bad");
    setup.epub();
    assert_eq!(err(setup.tool(search(""))), "search_query_empty");
}

// --- read_chapter ---

#[test]
fn a_chapter_by_number_and_the_one_being_read() {
    let setup = setup("chapter");
    let id = setup.epub();
    setup.show(&id, (1, 0), (1, 5), "reading");
    let current = Tool::ReadChapter {
        chapter: None,
        cursor: None,
    };
    let answer = setup.tool(current).unwrap();
    assert_eq!(answer["bookContent"]["chapter"]["title"], "Two");
    assert_eq!(book_text(&answer), TWO);
    assert_eq!(book_text(&setup.tool(chapter(3)).unwrap()), THREE);
    assert_eq!(err(setup.tool(chapter(4))), "chapter_not_found");
    assert_eq!(err(setup.tool(chapter(0))), "chapter_not_found");
}

#[test]
fn with_no_spoiler_a_later_chapter_is_refused_and_the_current_one_cut() {
    let setup = setup("chapter-cut");
    let id = setup.epub();
    setup.show(&id, (0, 0), (1, 9), "reading");
    setup.no_spoiler(&id, true).unwrap();
    assert_eq!(err(setup.tool(chapter(3))), "past_reached");
    assert_eq!(book_text(&setup.tool(chapter(2)).unwrap()), "Chapter t");
    assert_eq!(book_text(&setup.tool(chapter(1)).unwrap()), ONE);
}

#[test]
fn a_long_chapter_comes_in_pieces() {
    let setup = setup("chapter-long");
    let text: String = ('a'..='z').cycle().take(45_000).collect();
    let id = setup.book(BookFormat::Txt, &[&text], &[]);
    setup.show(&id, (0, 0), (0, 10), "reading");
    let pieces = setup.all_pieces(|cursor| Tool::ReadChapter {
        chapter: Some(1),
        cursor,
    });
    assert_eq!(pieces.len(), 3);
    assert_eq!(pieces.concat(), text);
}

// --- list_highlights and list_notes ---

impl Setup {
    fn highlight(&self, id: &str, at: Location, quote: &str) {
        let database = self.app.0.state::<Database>();
        let passage = Passage {
            location: at,
            anchor: HighlightAnchor::Epub { cfi: "/6/4".into() },
            quote: quote.into(),
            prefix: String::new(),
            suffix: String::new(),
        };
        let store = database.store().unwrap();
        let color = HighlightColor::Yellow;
        store
            .library
            .add_highlight(id, &passage, color, Some("mine"))
            .unwrap();
    }

    fn note(&self, id: &str, at: Option<Location>, body: &str) {
        let database = self.app.0.state::<Database>();
        let point = at.map(|location| NotePoint {
            location,
            anchor: NoteAnchor::Text { cfi: "/6/4".into() },
        });
        let store = database.store().unwrap();
        store.library.add_note(id, point.as_ref(), body).unwrap();
    }
}

fn items<'a>(answer: &'a Value, list: &str) -> &'a Vec<Value> {
    answer["bookContent"][list].as_array().expect("a list")
}

#[test]
fn highlights_are_listed_and_no_spoiler_hides_later_ones() {
    let setup = setup("highlights");
    let id = setup.epub();
    setup.highlight(&id, at(0, 18), "Capitu");
    setup.highlight(&id, at(2, 27), "Capitu");
    setup.show(&id, (0, 0), (0, 33), "reading");
    let all = setup.tool(Tool::ListHighlights { cursor: None }).unwrap();
    assert_eq!(items(&all, "highlights").len(), 2);
    assert_eq!(items(&all, "highlights")[0]["quote"], "Capitu");
    assert_eq!(items(&all, "highlights")[0]["note"], "mine");
    setup.no_spoiler(&id, true).unwrap();
    let read = setup.tool(Tool::ListHighlights { cursor: None }).unwrap();
    assert_eq!(items(&read, "highlights").len(), 1);
    assert_eq!(items(&read, "highlights")[0]["place"], place(0, 18));
}

#[test]
fn a_highlight_that_goes_past_what_was_read_is_hidden() {
    let setup = setup("highlights-edge");
    let id = setup.epub();
    setup.highlight(&id, at(0, 18), "Capitu");
    setup.show(&id, (0, 0), (0, 20), "reading");
    setup.no_spoiler(&id, true).unwrap();
    let answer = setup.tool(Tool::ListHighlights { cursor: None }).unwrap();
    assert!(items(&answer, "highlights").is_empty(), "{answer}");
}

#[test]
fn a_highlight_whose_quote_has_collapsed_spaces_is_hidden_past_the_reading() {
    let setup = setup("highlights-spaces");
    // The quote has one break where the book has a break and six spaces: its
    // size says it ends at 18, but it really ends at 24, after what was read.
    let raw = "First para.\n      Second para goes on.";
    let id = setup.book(BookFormat::Epub, &[raw], &[("One", 0)]);
    setup.highlight(&id, at(0, 6), "para.\nSecond");
    setup.show(&id, (0, 0), (0, 20), "reading");
    setup.no_spoiler(&id, true).unwrap();
    let answer = setup.tool(Tool::ListHighlights { cursor: None }).unwrap();
    assert!(items(&answer, "highlights").is_empty(), "{answer}");
    setup.no_spoiler(&id, false).unwrap();
    let answer = setup.tool(Tool::ListHighlights { cursor: None }).unwrap();
    assert_eq!(items(&answer, "highlights").len(), 1, "{answer}");
}

#[test]
fn a_highlight_whose_quote_is_not_in_the_text_is_hidden_with_no_spoiler() {
    let setup = setup("highlights-lost");
    let id = setup.epub();
    setup.highlight(&id, at(0, 0), "words that are not there");
    setup.show(&id, (0, 0), (0, 33), "reading");
    setup.no_spoiler(&id, true).unwrap();
    let answer = setup.tool(Tool::ListHighlights { cursor: None }).unwrap();
    assert!(items(&answer, "highlights").is_empty(), "{answer}");
}

#[test]
fn notes_are_listed_and_no_spoiler_hides_later_ones() {
    let setup = setup("notes");
    let id = setup.epub();
    setup.note(&id, None, "about the whole book");
    setup.note(&id, Some(at(0, 5)), "early");
    setup.note(&id, Some(at(2, 3)), "late");
    setup.show(&id, (0, 0), (0, 33), "reading");
    let all = setup.tool(Tool::ListNotes { cursor: None }).unwrap();
    assert_eq!(items(&all, "notes").len(), 3);
    setup.no_spoiler(&id, true).unwrap();
    let read = setup.tool(Tool::ListNotes { cursor: None }).unwrap();
    let bodies: Vec<_> = items(&read, "notes")
        .iter()
        .map(|n| n["body"].clone())
        .collect();
    assert!(bodies.contains(&json!("about the whole book")), "{read}");
    assert!(bodies.contains(&json!("early")), "{read}");
    assert!(!bodies.contains(&json!("late")), "{read}");
    assert_eq!(bodies.len(), 2, "{read}");
}

#[test]
fn long_lists_come_in_pieces() {
    let setup = setup("highlights-long");
    let id = setup.epub();
    let quote = "q".repeat(1_000);
    for _ in 0..30 {
        setup.highlight(&id, at(0, 1), &quote);
    }
    let (mut seen, mut cursor, mut calls) = (0, None, 0);
    loop {
        let answer = setup.tool(Tool::ListHighlights { cursor }).unwrap();
        let chars: usize = items(&answer, "highlights")
            .iter()
            .map(|item| item["quote"].as_str().unwrap().chars().count())
            .sum();
        assert!(chars <= MAX_RESPONSE_CHARS, "{chars}");
        seen += items(&answer, "highlights").len();
        calls += 1;
        match answer["next"].as_u64() {
            Some(next) => cursor = Some(next as u32),
            None => break,
        }
    }
    assert_eq!(seen, 30);
    assert!(calls > 1);
}

// --- The mode, per book ---

#[test]
fn no_spoiler_is_off_by_default_and_saved_per_book() {
    let setup = setup("mode");
    let first = setup.epub();
    let second = setup.epub();
    let mode = |id: &str| {
        let books = setup.app.invoke("list_books", json!({})).unwrap();
        let book = books
            .as_array()
            .unwrap()
            .iter()
            .find(|b| b["id"] == id)
            .cloned();
        book.unwrap()["noSpoiler"].clone()
    };
    assert_eq!(mode(&first), false);
    setup.no_spoiler(&first, true).unwrap();
    assert_eq!(mode(&first), true);
    assert_eq!(mode(&second), false);
    setup.no_spoiler(&first, false).unwrap();
    assert_eq!(mode(&first), false);
}

#[test]
fn no_spoiler_of_an_unknown_book_is_refused() {
    let setup = setup("mode-unknown");
    let refused = setup.no_spoiler(&new_id(), true);
    assert_eq!(refused, Err(json!({ "code": "not_found" })));
}

#[test]
fn the_new_commands_are_only_for_the_main_window() {
    let setup = setup("acl");
    let id = setup.epub();
    let other = setup.app.open("other");
    let calls = [
        ("set_no_spoiler", json!({ "bookId": id, "on": true })),
        (
            "set_reader_selection",
            json!({ "bookId": id, "selection": selection((0, 1), (0, 2), "") }),
        ),
    ];
    for (cmd, body) in calls {
        assert_denied_by_acl(setup.app.invoke_from(LOCAL_URL, &other, cmd, body));
    }
}

#[test]
fn many_short_notes_still_come_in_pages() {
    let setup = setup("notes-many");
    let id = setup.epub();
    for n in 0..250 {
        setup.note(&id, None, &format!("n{n}"));
    }
    let first = setup.tool(Tool::ListNotes { cursor: None }).unwrap();
    let count = items(&first, "notes").len();
    assert!(count <= 100, "{count} notes in one answer");
    assert!(first["next"].is_u64(), "{first}");
}
