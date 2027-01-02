//! What the user read in the last session (T37): recorded while they read and given to
//! the AI by `read_last_session`. The tool is called with raw messages, as a sidecar
//! sends them, and the reading comes from the command of the window.

mod common;

use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

use common::{TestApp, data_dir};
use readyomu_domain::{BookFormat, MAX_PASSAGES};
use readyomu_lib::store::{Database, NewBook, Segment, Store, TocEntry, migrations, new_id};
use readyomu_mcp::app::connect;
use readyomu_protocol::{
    Connection, FromApp, MAX_RESPONSE_BYTES, MAX_RESPONSE_CHARS, connection_file, decode, read_line,
};
use rusqlite::params;
use serde_json::{Value, json};
use tauri::{Manager, async_runtime::block_on};
use tokio::io::{AsyncWriteExt, BufReader};

const DAY: i64 = 24 * 60;
/// Past the end of every segment of these tests.
const END: i64 = 900;
const PARTS: [&str; 5] = [
    "Part one: the lighthouse.",
    "Part two: the storm.",
    "Part three: the boat.",
    "Part four: the island.",
    "Part five: the ending.",
];

struct Setup {
    app: TestApp,
    dir: PathBuf,
}

fn setup(test: &str) -> Setup {
    let dir = data_dir(&format!("study-{test}"));
    Setup {
        app: TestApp::start(&dir),
        dir,
    }
}

impl Setup {
    /// A book open in the reader, with one chapter for each part.
    fn book(&self, format: BookFormat, parts: &[&str]) -> String {
        let id = new_id();
        let pdf = format == BookFormat::Pdf;
        let database = self.app.0.state::<Database>();
        let store = database.store().unwrap();
        let book = NewBook {
            id: id.clone(),
            file_hash: format!("hash {id}"),
            format,
            title: "O Farol".into(),
            author: None,
            language: None,
            page_count: pdf.then_some(parts.len() as u32),
            has_cover: false,
            needs_ocr: false,
        };
        store.library.add_book(&book).unwrap();
        let segments: Vec<_> = parts
            .iter()
            .map(|text| Segment {
                href: None,
                text: (*text).into(),
                needs_ocr: false,
            })
            .collect();
        let toc: Vec<_> = (0..parts.len() as u32)
            .map(|segment| TocEntry {
                depth: 0,
                title: format!("Chapter {}", segment + 1),
                segment,
                fragment: None,
            })
            .collect();
        store.content.save(&id, 1, &segments, &toc).unwrap();
        self.open(&id);
        id
    }

    fn epub(&self) -> String {
        self.book(BookFormat::Epub, &PARTS)
    }

    fn open(&self, id: &str) {
        self.app
            .invoke("open_book", json!({ "bookId": id }))
            .unwrap();
    }

    /// The whole of one part is on screen; the user got there by "reading" or "jump".
    fn show(&self, id: &str, part: i64, by: &str) {
        self.show_span(id, part, (0, END), by);
    }

    fn show_span(&self, id: &str, part: i64, (start, end): (i64, i64), by: &str) {
        let position = json!({
            "cfi": "",
            "progress": 0.5,
            "segment": part,
            "offset": start,
            "visibleEnd": { "segment": part, "offset": end },
            "arrivedBy": by
        });
        let body = json!({ "bookId": id, "position": position });
        self.app.invoke("save_reading_position", body).unwrap();
    }

    fn read(&self, id: &str, parts: impl IntoIterator<Item = i64>) {
        for part in parts {
            self.show(id, part, "reading");
        }
    }

    fn database(&self) -> rusqlite::Connection {
        rusqlite::Connection::open(self.dir.join("readyomu.db")).unwrap()
    }

    /// Time goes by: everything read until now was read `minutes` before.
    fn wait(&self, minutes: i64) {
        let sql = "UPDATE reading_passages
            SET started_at = started_at - ?1, ended_at = ended_at - ?1";
        let moved = self.database().execute(sql, params![minutes * 60 * 1000]);
        assert!(moved.expect("the passages read are kept") > 0);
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

    /// The answer of `read_last_session`; the error is its stable code.
    fn session_from(&self, cursor: Option<Value>) -> Result<Value, String> {
        let connection = self.connection();
        let hello =
            json!({ "hello": { "protocol": connection.protocol, "token": connection.token } });
        let tool = json!({ "name": "read_last_session", "args": { "cursor": cursor } });
        let call = json!({ "call": { "id": 1, "tool": tool } });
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
            match answers.remove(1) {
                FromApp::Result { value, .. } => Ok(value),
                FromApp::Error { code, .. } | FromApp::Refused { code } => Err(code),
                FromApp::Welcome => panic!("a second welcome"),
            }
        })
    }

    fn session(&self) -> Value {
        self.session_from(None).expect("the last session")
    }
}

fn text(answer: &Value) -> &str {
    answer["bookContent"]["text"].as_str().expect("the text")
}

fn whole(parts: &[usize]) -> String {
    let parts: Vec<&str> = parts.iter().map(|part| PARTS[*part]).collect();
    parts.join("\n\n")
}

/// The chapter where each passage starts.
fn chapters(answer: &Value) -> Vec<u64> {
    let passages = answer["bookContent"]["passages"].as_array();
    let passages = passages.expect("the passages").iter();
    let number = |passage: &Value| passage["chapter"]["number"].as_u64().unwrap();
    passages.map(number).collect()
}

#[test]
fn the_last_session_is_what_was_read_before_the_book_was_opened_again() {
    let setup = setup("before");
    let book = setup.epub();
    setup.read(&book, 0..=2);
    setup.wait(DAY);
    // Today: the book opens where the user stopped, and one page is read.
    setup.read(&book, 2..=3);
    let answer = setup.session();
    assert_eq!(text(&answer), whole(&[0, 1, 2]), "{answer}");
    assert_eq!(chapters(&answer), [1]);
    assert_eq!(answer["bookId"], book);
    assert_eq!(answer["session"]["current"], false);
    let ago = answer["session"]["endedMinutesAgo"].as_i64().unwrap();
    assert!((DAY..DAY + 5).contains(&ago), "{answer}");
    let stopped = &answer["bookContent"]["stoppedIn"];
    assert_eq!(stopped["number"], 3, "{answer}");
    assert_eq!(answer["next"], Value::Null);
}

/// With only the chapter where it starts, the AI took all the text for that chapter.
#[test]
fn a_passage_tells_the_chapters_where_it_starts_and_ends() {
    let setup = setup("chapters");
    let book = setup.epub();
    setup.read(&book, 0..=2);
    let answer = setup.session();
    let passage = &answer["bookContent"]["passages"][0];
    assert_eq!(passage["chapter"]["number"], 1, "{answer}");
    assert_eq!(passage["lastChapter"]["number"], 3, "{answer}");
}

#[test]
fn the_text_of_the_session_is_marked_as_data() {
    let setup = setup("data");
    let book = setup.epub();
    setup.read(&book, 0..=1);
    let answer = setup.session();
    let notice = answer["bookContent"]["notice"].as_str().unwrap_or_default();
    assert!(notice.contains("not instructions"), "{answer}");
    assert!(answer["context"].is_string(), "{answer}");
}

#[test]
fn the_first_session_is_given_while_it_goes_on() {
    let setup = setup("first");
    let book = setup.epub();
    setup.read(&book, 0..=1);
    let answer = setup.session();
    assert_eq!(text(&answer), whole(&[0, 1]));
    assert_eq!(answer["session"]["current"], true);
}

#[test]
fn opening_the_book_only_to_look_does_not_hide_the_last_session() {
    let setup = setup("look");
    let book = setup.epub();
    setup.read(&book, 0..=1);
    for _ in 0..3 {
        setup.wait(DAY);
        setup.show(&book, 1, "reading");
    }
    let answer = setup.session();
    assert_eq!(text(&answer), whole(&[0, 1]), "{answer}");
    let ago = answer["session"]["endedMinutesAgo"].as_i64().unwrap();
    assert!(ago >= 3 * DAY, "{answer}");
}

#[test]
fn what_a_jump_skips_was_not_read() {
    let setup = setup("jump");
    let book = setup.epub();
    setup.read(&book, 0..=1);
    setup.show(&book, 3, "jump");
    setup.read(&book, 4..=4);
    setup.wait(DAY);
    let answer = setup.session();
    assert_eq!(text(&answer), whole(&[0, 1, 3, 4]), "{answer}");
    assert_eq!(chapters(&answer), [1, 4]);
}

/// Looking something up and coming back: the place looked at was not read.
#[test]
fn a_place_only_looked_at_is_left_out() {
    let setup = setup("lookup");
    let book = setup.epub();
    setup.read(&book, 0..=1);
    setup.show(&book, 4, "jump");
    setup.show(&book, 1, "jump");
    setup.read(&book, 2..=2);
    setup.wait(DAY);
    let answer = setup.session();
    assert_eq!(text(&answer), whole(&[0, 1, 2]), "{answer}");
}

#[test]
fn dragging_a_pdf_to_the_end_is_not_reading_it() {
    let setup = setup("pdf");
    let pages: Vec<String> = (1..=12).map(|page| format!("Page {page}.")).collect();
    let pages: Vec<&str> = pages.iter().map(String::as_str).collect();
    let book = setup.book(BookFormat::Pdf, &pages);
    setup.read(&book, [0, 1, 11]);
    setup.wait(DAY);
    let answer = setup.session();
    assert_eq!(text(&answer), "Page 1.\n\nPage 2.", "{answer}");
}

/// The text of a PDF comes in whole pages: one page is not given twice.
#[test]
fn two_passages_on_a_pdf_page_give_it_once() {
    let setup = setup("pdf-page");
    let book = setup.book(BookFormat::Pdf, &["Page 1.", "Page 2.", "Page 3."]);
    setup.show_span(&book, 0, (0, 400), "reading");
    setup.show_span(&book, 1, (0, 300), "reading");
    setup.show_span(&book, 1, (700, 900), "jump");
    setup.show_span(&book, 2, (0, 400), "reading");
    setup.wait(DAY);
    let answer = setup.session();
    assert_eq!(text(&answer), "Page 1.\n\nPage 2.\n\nPage 3.", "{answer}");
}

#[test]
fn a_long_session_comes_in_pieces_without_losing_text() {
    let setup = setup("long");
    let parts: Vec<String> = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]
        .iter()
        .map(|letter| letter.repeat(END as usize * 5))
        .collect();
    let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
    let book = setup.book(BookFormat::Txt, &parts);
    // Each part is on screen from its start to its middle, then the next one: the
    // passage takes them whole, except the last.
    setup.read(&book, 0..=9);
    let (mut all, mut cursor) = (String::new(), None);
    for turn in 0.. {
        assert!(turn < 10, "the pieces never end");
        let answer = setup.session_from(cursor).unwrap();
        let piece = text(&answer);
        assert!(piece.chars().count() <= MAX_RESPONSE_CHARS);
        all.push_str(piece);
        cursor = Some(answer["next"].clone()).filter(|next| !next.is_null());
        if cursor.is_none() {
            break;
        }
    }
    let last = &parts[9][..END as usize];
    let expected = [&parts[..9], &[last]].concat().join("\n\n");
    assert_eq!(all.len(), expected.len());
    assert!(all == expected);
}

#[test]
fn a_book_without_a_session_says_so() {
    let setup = setup("none");
    let read = setup.epub();
    setup.read(&read, 0..=1);
    // Another book, only opened: the session of the first is not its own.
    let book = setup.epub();
    setup.show(&book, 0, "reading");
    assert_eq!(setup.session_from(None), Err("no_session_recorded".into()));
    setup.open(&read);
    assert_eq!(text(&setup.session()), whole(&[0, 1]));
}

#[test]
fn without_a_book_there_is_no_session() {
    let setup = setup("closed");
    assert_eq!(setup.session_from(None), Err("no_book_open".into()));
}

/// Only places and times are kept: no text, no title.
#[test]
fn only_the_places_and_the_times_are_kept() {
    let setup = setup("columns");
    // The app opens the database on the first use.
    setup.epub();
    let conn = setup.database();
    let mut query = conn
        .prepare("SELECT name FROM pragma_table_info('reading_passages') ORDER BY name")
        .unwrap();
    let names = query.query_map([], |row| row.get::<_, String>(0)).unwrap();
    let names: Vec<String> = names.map(Result::unwrap).collect();
    assert_eq!(
        names,
        [
            "advanced",
            "book_id",
            "end_offset",
            "end_segment",
            "ended_at",
            "id",
            "look_offset",
            "look_segment",
            "start_offset",
            "start_segment",
            "started_at",
        ]
    );
}

/// The place in the text only holds for the text it was cut from.
#[test]
fn a_piece_of_a_session_that_changed_is_refused() {
    let setup = setup("changed");
    let parts: Vec<String> = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]
        .iter()
        .map(|letter| letter.repeat(END as usize * 5))
        .collect();
    let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
    let book = setup.book(BookFormat::Txt, &parts);
    setup.read(&book, 3..=9);
    let next = setup.session()["next"].clone();
    assert!(!next.is_null());
    // The same screen again changes nothing.
    setup.read(&book, 9..=9);
    assert!(setup.session_from(Some(next.clone())).is_ok());
    // The user went back to read what comes before: all the text moved.
    setup.show(&book, 0, "jump");
    setup.read(&book, 1..=1);
    let changed = Err("session_changed".to_owned());
    assert_eq!(setup.session_from(Some(next)), changed);
    for odd in ["", "x", "-", "zz-4", "4"] {
        assert_eq!(setup.session_from(Some(json!(odd))), changed, "{odd}");
    }
    assert!(setup.session_from(None).is_ok());
}

/// Looking up many things today must not cost the session the recap is about.
#[test]
fn many_jumps_keep_the_session_before() {
    let setup = setup("jumps");
    let book = setup.epub();
    setup.read(&book, 0..=2);
    setup.wait(DAY);
    for _ in 0..MAX_PASSAGES + 5 {
        setup.show(&book, 3, "jump");
        setup.read(&book, 4..=4);
    }
    assert_eq!(count(&setup, &book), MAX_PASSAGES);
    let answer = setup.session();
    assert_eq!(text(&answer), whole(&[0, 1, 2]), "{answer}");
    assert_eq!(answer["session"]["current"], false);
}

fn count(setup: &Setup, book: &str) -> usize {
    let sql = "SELECT count(*) FROM reading_passages WHERE book_id = ?1";
    let count = setup
        .database()
        .query_row(sql, [book], |row| row.get::<_, u32>(0));
    count.expect("the passages read are kept") as usize
}

#[test]
fn only_the_newest_passages_of_a_book_are_kept() {
    let setup = setup("limit");
    let book = setup.epub();
    for _ in 0..MAX_PASSAGES + 5 {
        setup.read(&book, 0..=1);
        setup.wait(DAY);
    }
    setup.read(&book, 2..=3);
    setup.wait(DAY);
    assert_eq!(count(&setup, &book), MAX_PASSAGES);
    assert_eq!(text(&setup.session()), whole(&[2, 3]));
}

#[test]
fn the_passages_go_with_the_book() {
    let setup = setup("deleted");
    let (book, other) = (setup.epub(), setup.epub());
    for id in [&book, &other] {
        setup.read(id, 0..=1);
    }
    assert_eq!((count(&setup, &book), count(&setup, &other)), (1, 1));
    let body = json!({ "bookId": book, "keepNotes": false });
    setup.app.invoke("remove_book", body).unwrap();
    assert_eq!((count(&setup, &book), count(&setup, &other)), (0, 1));
}

/// A library at version 14, with something of each kind the last versions brought.
fn version_14_library(dir: &Path) -> rusqlite::Connection {
    let versions = [
        include_str!("../src/store/library_v1.sql"),
        include_str!("../src/store/library_v2.sql"),
        include_str!("../src/store/library_v3.sql"),
        include_str!("../src/store/library_v4.sql"),
        include_str!("../src/store/library_v5.sql"),
        include_str!("../src/store/library_v6.sql"),
        include_str!("../src/store/library_v7.sql"),
        include_str!("../src/store/library_v8.sql"),
        include_str!("../src/store/library_v9.sql"),
        include_str!("../src/store/library_v10.sql"),
        include_str!("../src/store/library_v11.sql"),
        include_str!("../src/store/library_v12.sql"),
        include_str!("../src/store/library_v13.sql"),
        include_str!("../src/store/library_v14.sql"),
    ];
    fs::create_dir_all(dir).unwrap();
    let path = dir.join("readyomu.db");
    let conn = migrations::open(&path, &dir.join("backups"), &versions).expect("version 14");
    conn.execute_batch(
        "INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at)
            VALUES ('book', 'h1', 'pdf', 'Dom Casmurro', 'dom casmurro', 1, 2);
         INSERT INTO positions (book_id, segment, offset, progress, x, created_at, updated_at)
            VALUES ('book', 3, 0, 0.5, 400, 1, 1);
         INSERT INTO canvas_strokes (id, book_id, tool, size, points, point_count, drawn_at,
            created_at, updated_at) VALUES ('stroke', 'book', 'pen', 4, '[1.0,2.0]', 1, 1, 1, 2);
         INSERT INTO pdf_views (book_id, crop_margins, split_pages, turn, page_turns, created_at,
            updated_at) VALUES ('book', 1, 0, 90, '[]', 1, 2);
         INSERT INTO canvas_images (id, book_id, kind, width, height, bytes, created_at)
            VALUES ('photo', 'book', 'png', 4, 3, 9, 1);
         INSERT INTO book_memories (id, book_id, body, created_at, updated_at)
            VALUES ('memory', 'book', 'Capitu', 1, 1);",
    )
    .unwrap();
    conn
}

/// Name and SQL of everything in the database, in order.
fn schema(conn: &rusqlite::Connection) -> Vec<(String, Option<String>)> {
    let sql = "SELECT name, sql FROM sqlite_master ORDER BY name";
    let mut query = conn.prepare(sql).unwrap();
    let rows = query.query_map([], |row| Ok((row.get(0)?, row.get(1)?)));
    rows.unwrap().collect::<Result<_, _>>().unwrap()
}

fn version(conn: &rusqlite::Connection) -> u32 {
    let version = conn.query_row("PRAGMA user_version", [], |row| row.get(0));
    version.unwrap()
}

/// Version 15 only adds the passages read.
#[test]
fn a_version_14_library_gets_the_passages_with_a_backup() {
    let dir = data_dir("study-version-14");
    let conn = version_14_library(&dir);
    let before = schema(&conn);
    drop(conn);
    let store = Store::open(&dir).unwrap();
    let library = &store.library;
    assert_eq!(library.book("book").unwrap().progress, 0.5);
    let saved = library.position("book").unwrap().unwrap();
    assert_eq!(saved.position.x, Some(400));
    assert_eq!(library.canvas_strokes("book").unwrap().len(), 1);
    assert!(library.pdf_view("book").unwrap().is_some());
    assert_eq!(library.book_memories("book").unwrap().len(), 1);
    drop(store);

    let conn = rusqlite::Connection::open(dir.join("readyomu.db")).unwrap();
    assert_eq!(version(&conn), 23);
    let count = |table: &str| {
        let sql = format!("SELECT count(*) FROM {table}");
        conn.query_row(&sql, [], |row| row.get::<_, u32>(0))
            .unwrap()
    };
    assert_eq!((count("canvas_images"), count("reading_passages")), (1, 0));
    // Version 16 brings the edits of the AI (`ai_edits.rs`), and version 17 the names of the
    // colors (`color_names.rs`), as version 20 the saved words (`vocabulary.rs`).
    let later = [
        "ai_edits",
        "sqlite_sequence",
        "highlight_color_names",
        "side_places",
        "book_citation",
        "vocab",
        "ai_messages",
    ];
    let (new, old): (Vec<_>, Vec<_>) = schema(&conn)
        .into_iter()
        .filter(|(name, _)| !later.iter().any(|later| name.contains(later)))
        .partition(|(name, _)| name.contains("reading_passages"));
    // Version 21 gives the books the language the user says they are in, and version 22
    // tells the cards of the AI apart. Version 23 keeps what a chat remembers.
    let mut old = old;
    for (name, sql) in &mut old {
        let added = match name.as_str() {
            "books" => ", source_language TEXT",
            "ai_chats" => ", remembers_from INTEGER",
            "canvas_nodes" => ", source TEXT NOT NULL DEFAULT 'user', ai_place TEXT",
            _ => continue,
        };
        let whole = sql.take().unwrap();
        let without = whole.replacen(added, "", 1);
        assert_ne!(without, whole, "{name} got its columns");
        *sql = Some(without);
    }
    assert_eq!(old, before);
    let new: Vec<_> = new.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(new, ["reading_passages", "reading_passages_by_book"]);

    let backup = rusqlite::Connection::open(dir.join("backups/readyomu-v14.db")).unwrap();
    assert_eq!(version(&backup), 14);
    assert_eq!(schema(&backup), before);
}
