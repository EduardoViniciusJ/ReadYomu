//! The reading tools of the AI (T35), from the sidecar's client to the app and
//! back, on a running app with its databases in a temporary folder.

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
    assert!(context.contains("has read up to"), "{context}");
}

// --- get_current_position ---

#[test]
fn the_position_tells_progress_and_chapter() {
    let setup = setup("position");
    let id = setup.epub();
    setup.show(&id, (1, 0), (1, 10), "reading");
    let answer = setup.tool(Tool::GetCurrentPosition).unwrap();
    assert_eq!(answer["bookContent"]["chapter"]["number"], 2, "{answer}");
    assert_eq!(answer["bookContent"]["chapter"]["title"], "Two", "{answer}");
    assert!(answer.get("noSpoiler").is_none(), "{answer}");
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
fn after_a_jump_forward_the_page_is_the_one_on_screen() {
    let setup = setup("page-jump");
    let id = setup.epub();
    setup.show(&id, (0, 0), (0, 17), "reading");
    setup.show(&id, (2, 0), (2, 10), "jump");
    assert_eq!(book_text(&setup.tool(page(None)).unwrap()), "Chapter th");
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
fn the_search_finds_every_hit_in_the_book() {
    let setup = setup("search");
    let id = setup.epub();
    setup.show(&id, (0, 0), (0, 33), "reading");
    let answer = setup.tool(search("capitu")).unwrap();
    assert_eq!(hits(&answer).len(), 2, "{answer}");
    assert_eq!(hits(&answer)[0]["place"], place(0, 18));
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
fn highlights_of_the_whole_book_are_listed() {
    let setup = setup("highlights");
    let id = setup.epub();
    setup.highlight(&id, at(0, 18), "Capitu");
    setup.highlight(&id, at(2, 27), "Capitu");
    setup.show(&id, (0, 0), (0, 33), "reading");
    let all = setup.tool(Tool::ListHighlights { cursor: None }).unwrap();
    assert_eq!(items(&all, "highlights").len(), 2);
    assert_eq!(items(&all, "highlights")[0]["quote"], "Capitu");
    assert_eq!(items(&all, "highlights")[0]["note"], "mine");
    assert_eq!(items(&all, "highlights")[1]["place"], place(2, 27));
}

#[test]
fn notes_of_the_whole_book_are_listed() {
    let setup = setup("notes");
    let id = setup.epub();
    setup.note(&id, None, "about the whole book");
    setup.note(&id, Some(at(0, 5)), "early");
    setup.note(&id, Some(at(2, 3)), "late");
    setup.show(&id, (0, 0), (0, 33), "reading");
    let all = setup.tool(Tool::ListNotes { cursor: None }).unwrap();
    let bodies: Vec<_> = items(&all, "notes")
        .iter()
        .map(|n| n["body"].clone())
        .collect();
    assert_eq!(bodies.len(), 3, "{all}");
    for body in ["about the whole book", "early", "late"] {
        assert!(bodies.contains(&json!(body)), "{all}");
    }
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

// --- Commands ---

#[test]
fn the_selection_command_is_only_for_the_main_window() {
    let setup = setup("acl");
    let id = setup.epub();
    let other = setup.app.open("other");
    let body = json!({ "bookId": id, "selection": selection((0, 1), (0, 2), "") });
    let cmd = "set_reader_selection";
    assert_denied_by_acl(setup.app.invoke_from(LOCAL_URL, &other, cmd, body));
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

// --- Notes inside highlights ---

impl Setup {
    fn highlight_with(&self, id: &str, at: Location, quote: &str, note: Option<&str>) {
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
        let library = &store.library;
        library.add_highlight(id, &passage, color, note).unwrap();
    }
}

#[test]
fn notes_written_on_highlights_are_listed_in_reading_order() {
    let setup = setup("notes-highlights");
    let id = setup.epub();
    setup.highlight_with(&id, at(1, 4), "two text", Some("on a highlight"));
    setup.highlight_with(&id, at(0, 2), "no note here", None);
    setup.note(&id, Some(at(2, 3)), "late");
    setup.note(&id, Some(at(0, 5)), "early");
    setup.note(&id, None, "whole book");
    let all = setup.tool(Tool::ListNotes { cursor: None }).unwrap();
    let notes = items(&all, "notes");
    let bodies: Vec<_> = notes.iter().map(|n| n["body"].as_str().unwrap()).collect();
    assert_eq!(bodies, ["whole book", "early", "on a highlight", "late"]);
    let kinds: Vec<_> = notes.iter().map(|n| n["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["note", "note", "highlight", "note"]);
    assert_eq!(notes[2]["quote"], "two text");
    assert_eq!(notes[2]["place"], place(1, 4));
    assert_eq!(notes[2]["chapter"]["title"], "Two");
    assert_eq!(notes[1]["source"], "user");
    // The AI edits an item by its id: every kind has one.
    assert!(notes.iter().all(|note| note["id"].is_string()), "{all}");
    assert_eq!(notes[2]["source"], "user");
}

#[test]
fn long_notes_on_highlights_come_in_pieces_without_a_loss() {
    let setup = setup("notes-highlights-long");
    let id = setup.epub();
    let quote = "q".repeat(3_000);
    for n in 0..12 {
        setup.highlight_with(&id, at(0, n), &quote, Some(&format!("h{n}")));
        setup.note(&id, Some(at(1, n)), &format!("n{n}"));
    }
    let (mut seen, mut cursor, mut calls) = (Vec::new(), None, 0);
    loop {
        let answer = setup.tool(Tool::ListNotes { cursor }).unwrap();
        let text = |item: &Value, field: &str| item[field].as_str().unwrap_or("").len();
        let notes = items(&answer, "notes");
        let chars: usize = notes
            .iter()
            .map(|n| text(n, "body") + text(n, "quote"))
            .sum();
        assert!(chars <= MAX_RESPONSE_CHARS, "{chars}");
        seen.extend(notes.iter().map(|n| n["body"].as_str().unwrap().to_owned()));
        calls += 1;
        match answer["next"].as_u64() {
            Some(next) => cursor = Some(next as u32),
            None => break,
        }
    }
    let expected = (0..12).map(|n| format!("h{n}"));
    let expected: Vec<_> = expected.chain((0..12).map(|n| format!("n{n}"))).collect();
    assert_eq!(seen, expected);
    assert!(calls > 1);
}

// --- A selection or a page that does not fit ---

#[test]
fn a_selection_that_fits_is_not_marked_as_cut() {
    let setup = setup("cut-none");
    let id = setup.epub();
    setup.select(&id, selection((0, 18), (2, 7), "")).unwrap();
    let answer = setup.tool(Tool::GetSelection).unwrap();
    assert_eq!(answer["truncated"], json!(false), "{answer}");
}

/// The window sends the start of a long PDF text and says it cut the rest.
#[test]
fn a_pdf_selection_cut_by_the_window_says_so() {
    let setup = setup("cut-pdf");
    let id = setup.book(BookFormat::Pdf, &["page one"], &[]);
    let start = "x".repeat(MAX_RESPONSE_CHARS);
    let mut cut = selection((0, 1), (0, 900), &start);
    cut["truncated"] = json!(true);
    setup.select(&id, cut).unwrap();
    let answer = setup.tool(Tool::GetSelection).unwrap();
    assert_eq!(book_text(&answer), start);
    assert_eq!(answer["truncated"], json!(true));
}

#[test]
fn a_selection_over_too_many_parts_says_it_was_cut() {
    let setup = setup("cut-parts");
    let parts: Vec<String> = (0..9).map(|n| format!("part {n}")).collect();
    let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
    let id = setup.book(BookFormat::Epub, &parts, &[]);
    setup.select(&id, selection((0, 0), (7, 6), "")).unwrap();
    let answer = setup.tool(Tool::GetSelection).unwrap();
    assert!(book_text(&answer).ends_with("part 7"), "{answer}");
    assert_eq!(answer["truncated"], json!(false), "eight parts fit");
    setup.select(&id, selection((0, 0), (8, 6), "")).unwrap();
    let answer = setup.tool(Tool::GetSelection).unwrap();
    assert!(!book_text(&answer).contains("part 8"), "{answer}");
    assert_eq!(answer["truncated"], json!(true));
}

#[test]
fn a_long_selection_of_the_book_says_it_was_cut() {
    let setup = setup("cut-long");
    let long = "y".repeat(MAX_RESPONSE_CHARS + 1);
    let id = setup.book(BookFormat::Txt, &[&long], &[]);
    let end = MAX_RESPONSE_CHARS as i64;
    setup.select(&id, selection((0, 0), (0, end), "")).unwrap();
    let answer = setup.tool(Tool::GetSelection).unwrap();
    assert_eq!(answer["truncated"], json!(false), "exactly the limit");
    setup
        .select(&id, selection((0, 0), (0, end + 1), ""))
        .unwrap();
    let answer = setup.tool(Tool::GetSelection).unwrap();
    assert_eq!(book_text(&answer).len(), MAX_RESPONSE_CHARS);
    assert_eq!(answer["truncated"], json!(true));
}

#[test]
fn a_page_over_too_many_parts_says_it_was_cut() {
    let setup = setup("cut-page");
    let id = setup.book(BookFormat::Pdf, &["page"; 9], &[]);
    setup.show(&id, (0, 0), (7, 1000), "reading");
    let answer = setup.tool(page(None)).unwrap();
    assert_eq!(answer["truncated"], json!(false), "{answer}");
    setup.show(&id, (0, 0), (8, 1000), "reading");
    let answer = setup.tool(page(None)).unwrap();
    assert_eq!(answer["truncated"], json!(true), "{answer}");
}
