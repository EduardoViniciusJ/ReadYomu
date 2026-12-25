//! Search in every book of the library: the results, the index behind them and the
//! `search_library` command.

mod common;

use std::{
    collections::BTreeSet,
    fs,
    path::Path,
    time::{Duration, Instant},
};

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::{
    indexer::sync,
    library_search::{BOOKS_PER_PAGE, HITS_PER_BOOK, LibraryPage, search},
    search_book,
    store::{Added, Annotations, Database, NewBook, Segment, Store, new_id},
};
use serde_json::{Value, json};
use tauri::Manager;

fn open(test: &str) -> Store {
    Store::open(&data_dir(&format!("library-search-{test}"))).unwrap()
}

fn new_book(title: &str, format: BookFormat) -> NewBook {
    let id = new_id();
    NewBook {
        id: id.clone(),
        file_hash: id,
        format,
        title: title.into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    }
}

fn save(store: &Store, id: &str, version: u32, texts: &[&str]) {
    let segment = |text: &&str| Segment {
        text: (*text).to_owned(),
        ..Segment::default()
    };
    let segments: Vec<Segment> = texts.iter().map(segment).collect();
    store.content.save(id, version, &segments, &[]).unwrap();
}

fn add(store: &Store, title: &str, format: BookFormat, texts: &[&str]) -> String {
    let book = new_book(title, format);
    store.library.add_book(&book).unwrap();
    save(store, &book.id, 1, texts);
    book.id
}

fn json_of(page: &LibraryPage) -> Value {
    serde_json::to_value(page).unwrap()
}

fn titles(page: &Value) -> Vec<String> {
    let books = page["books"].as_array().unwrap().iter();
    books
        .map(|found| found["book"]["title"].as_str().unwrap().to_owned())
        .collect()
}

/// The titles of every page.
fn all_titles(store: &Store, query: &str) -> Vec<String> {
    let (mut found, mut cursor) = (Vec::new(), None);
    loop {
        let page = search(store, query, cursor.as_deref()).unwrap();
        found.extend(titles(&json_of(&page)));
        cursor = page.next_cursor;
        if cursor.is_none() {
            return found;
        }
    }
}

fn indexed(store: &Store) -> BTreeSet<String> {
    store.search.books().into_iter().collect()
}

#[test]
fn finds_the_place_in_every_format_with_and_without_the_index() {
    let store = open("formats");
    add(
        &store,
        "Epub",
        BookFormat::Epub,
        &["Prefácio", "Meu coração partido."],
    );
    add(
        &store,
        "Pdf",
        BookFormat::Pdf,
        &["capa", "", "um CORACAO\npartido"],
    );
    add(&store, "Txt", BookFormat::Txt, &["😀 coração  partido"]);
    add(
        &store,
        "Outro",
        BookFormat::Txt,
        &["coração inteiro, partido"],
    );

    let before = json_of(&search(&store, "coração partido", None).unwrap());
    assert_eq!(titles(&before), ["Epub", "Pdf", "Txt"]);
    let hit = |book: usize| before["books"][book]["hits"][0].clone();
    assert_eq!(hit(0)["locator"], json!({ "segment": 1, "offset": 4 }));
    assert_eq!(
        hit(0)["snippet"],
        json!({ "before": "Meu ", "match": "coração partido", "after": "." })
    );
    assert_eq!(hit(1)["locator"], json!({ "segment": 2, "offset": 0 }));
    assert_eq!(hit(1)["snippet"]["match"], "CORACAO partido");
    assert_eq!(hit(2)["locator"], json!({ "segment": 0, "offset": 3 }));
    assert_eq!(before["nextCursor"], Value::Null);

    assert_eq!(sync(&store).unwrap(), 4);
    let after = search(&store, "coração partido", None).unwrap();
    assert_eq!(json_of(&after), before);
}

#[test]
fn a_book_shows_its_first_hits_and_search_book_goes_on() {
    let store = open("limit");
    let id = add(
        &store,
        "Um",
        BookFormat::Epub,
        &["sol sol", "lua", "sol sol sol"],
    );
    sync(&store).unwrap();
    let page = search(&store, "sol", None).unwrap();
    let found = &page.books[0];
    assert_eq!(found.hits.len(), HITS_PER_BOOK);
    assert_eq!(found.hits[2].locator.segment, 2);
    let rest = search_book(&store, &id, "sol", found.next_cursor.as_deref()).unwrap();
    assert_eq!(rest.hits.len(), 2);
    assert_eq!(rest.hits[0].locator.offset, 4);
}

#[test]
fn books_come_by_title_a_page_at_a_time() {
    let store = open("pages");
    let expected: Vec<String> = (0..BOOKS_PER_PAGE * 2 + 5)
        .map(|n| format!("Livro {n:03}"))
        .collect();
    for title in expected.iter().rev() {
        add(&store, title, BookFormat::Epub, &["um coração"]);
    }
    let first = search(&store, "coração", None).unwrap();
    assert_eq!(first.books.len(), BOOKS_PER_PAGE);
    assert_eq!(all_titles(&store, "coração"), expected);
    sync(&store).unwrap();
    assert_eq!(all_titles(&store, "coração"), expected);
}

/// A small generator, so every run tries the same queries.
struct Random(u64);

impl Random {
    fn below(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % limit as u64) as usize
    }
}

#[test]
fn the_index_never_loses_a_hit() {
    const WORDS: [&str; 16] = [
        "coração",
        "Coracao",
        "só",
        "eu",
        "não",
        "“aspas”",
        "d’água",
        "mente",
        "lentamente",
        "愛している",
        "각하",
        "😀",
        "\n",
        "  ",
        "NEAR",
        "a*b",
    ];
    let store = open("random");
    let mut random = Random(42);
    let texts: Vec<String> = (0..12)
        .map(|_| {
            let words = 200 + random.below(3_000);
            let words = (0..words).map(|_| WORDS[random.below(WORDS.len())]);
            words.collect::<Vec<_>>().join(" ")
        })
        .collect();
    for (n, text) in texts.iter().enumerate() {
        add(&store, &format!("Livro {n:02}"), BookFormat::Txt, &[text]);
    }
    let queries: Vec<String> = (0..150)
        .map(|_| {
            let text: Vec<char> = texts[random.below(texts.len())].chars().collect();
            let from = random.below(text.len() - 60);
            text[from..from + 1 + random.below(40)].iter().collect()
        })
        .filter(|query: &String| query.chars().any(char::is_alphanumeric))
        .collect();
    let answers = || -> Vec<Value> {
        let found = queries.iter().map(|query| search(&store, query, None));
        found.map(|page| json_of(&page.unwrap())).collect()
    };
    let direct = answers();
    assert!(direct.iter().all(|page| !titles(page).is_empty()));
    assert_eq!(sync(&store).unwrap(), 12);
    for ((query, direct), indexed) in queries.iter().zip(direct).zip(answers()) {
        assert_eq!(indexed, direct, "query {query:?}");
    }
}

#[test]
fn typed_index_syntax_is_only_text() {
    let store = open("syntax");
    add(
        &store,
        "Um",
        BookFormat::Txt,
        &["sol OR lua, a*b, NEAR(sol lua)"],
    );
    add(
        &store,
        "Dois",
        BookFormat::Txt,
        &["sol e lua, com \"aspas\" no meio"],
    );
    sync(&store).unwrap();
    let found = |query| all_titles(&store, query);
    assert_eq!(found("sol OR lua"), ["Um"]);
    assert_eq!(found("NEAR(sol lua)"), ["Um"]);
    assert_eq!(found("a*b"), ["Um"]);
    assert_eq!(found("com \"aspas\" no"), ["Dois"]);
    for query in ["sol*", "sol AND lua", "text:sol", "^sol", "\"sol\" \"lua\""] {
        assert_eq!(found(query), [""; 0], "{query}");
    }
}

#[test]
fn syncing_indexes_only_what_is_missing() {
    let store = open("sync");
    let one = add(&store, "Um", BookFormat::Txt, &["um coração"]);
    assert_eq!(sync(&store).unwrap(), 1);
    let two = add(&store, "Dois", BookFormat::Txt, &["dois corações"]);
    assert_eq!(sync(&store).unwrap(), 1);
    assert_eq!(sync(&store).unwrap(), 0);
    assert_eq!(indexed(&store), BTreeSet::from([one.clone(), two]));

    // Extracted again by a newer extractor: the old blocks are no longer right.
    save(&store, &one, 2, &["um sol"]);
    assert_eq!(all_titles(&store, "um sol"), ["Um"]);
    assert_eq!(sync(&store).unwrap(), 1);
    assert_eq!(all_titles(&store, "um sol"), ["Um"]);
    assert_eq!(all_titles(&store, "um coração"), [""; 0]);
}

#[test]
fn a_removed_book_leaves_the_results_and_the_index() {
    let store = open("removed");
    let mut book = new_book("Um", BookFormat::Txt);
    store.library.add_book(&book).unwrap();
    save(&store, &book.id, 1, &["um coração"]);
    let two = add(&store, "Dois", BookFormat::Txt, &["dois corações"]);
    sync(&store).unwrap();

    store.remove_book(&book.id, Annotations::Keep).unwrap();
    // At once, before the index follows.
    assert_eq!(all_titles(&store, "coraç"), ["Dois"]);
    assert_eq!(sync(&store).unwrap(), 0);
    assert_eq!(indexed(&store), BTreeSet::from([two]));

    // The same file comes back with the id it had.
    let old = std::mem::replace(&mut book.id, new_id());
    let restored = store.library.add_book(&book).unwrap();
    assert_eq!(restored, Added::Restored(old.clone()));
    save(&store, &old, 1, &["um coração"]);
    assert_eq!(sync(&store).unwrap(), 1);
    assert_eq!(all_titles(&store, "coraç"), ["Dois", "Um"]);
}

#[test]
fn a_book_without_text_is_skipped() {
    let store = open("no_text");
    store
        .library
        .add_book(&new_book("Vazio", BookFormat::Pdf))
        .unwrap();
    add(&store, "Um", BookFormat::Txt, &["um coração"]);
    assert_eq!(all_titles(&store, "coração"), ["Um"]);
    assert_eq!(sync(&store).unwrap(), 1);
    assert_eq!(all_titles(&store, "coração"), ["Um"]);
}

#[test]
fn a_damaged_index_is_built_again() {
    let dir = data_dir("library-search-damaged");
    let store = Store::open(&dir).unwrap();
    add(&store, "Um", BookFormat::Txt, &["um coração"]);
    assert_eq!(sync(&store).unwrap(), 1);
    drop(store);
    for suffix in ["-wal", "-shm"] {
        let _ = fs::remove_file(dir.join(format!("search.db{suffix}")));
    }
    fs::write(dir.join("search.db"), "not a database".repeat(100)).unwrap();

    let store = Store::open(&dir).unwrap();
    assert_eq!(all_titles(&store, "coração"), ["Um"]);
    assert_eq!(sync(&store).unwrap(), 1);
    assert_eq!(indexed(&store).len(), 1);
}

#[test]
fn searches_while_another_connection_writes_the_index() {
    let dir = data_dir("library-search-busy");
    let store = Store::open(&dir).unwrap();
    add(&store, "Um", BookFormat::Txt, &["um coração"]);
    assert_eq!(sync(&store).unwrap(), 1);
    let writer = rusqlite::Connection::open(dir.join("search.db")).unwrap();
    writer.execute_batch("BEGIN IMMEDIATE").unwrap();
    let started = Instant::now();
    assert_eq!(all_titles(&store, "coração"), ["Um"]);
    assert!(started.elapsed() < Duration::from_secs(2));
}

fn start(test: &str) -> TestApp {
    TestApp::start(&data_dir(&format!("library-search-{test}")))
}

fn store(app: &TestApp) -> &Store {
    app.0.state::<Database>().inner().store().unwrap()
}

fn ask(app: &TestApp, query: &str, cursor: Value) -> Result<Value, Value> {
    app.invoke(
        "search_library",
        json!({ "query": query, "cursor": cursor }),
    )
}

fn wait_until(what: &str, done: impl Fn() -> bool) {
    let started = Instant::now();
    while !done() {
        assert!(started.elapsed() < Duration::from_secs(20), "never {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn the_command_answers_with_the_book_and_its_hits() {
    let app = start("command");
    let id = add(store(&app), "Um", BookFormat::Txt, &["um coração"]);
    let page = ask(&app, "coracao", Value::Null).unwrap();
    assert_eq!(page["books"][0]["book"]["id"], json!(id));
    assert_eq!(page["books"][0]["book"]["format"], "txt");
    assert_eq!(page["books"][0]["nextCursor"], Value::Null);
    assert_eq!(page["books"][0]["hits"][0]["snippet"]["match"], "coração");
    assert_eq!(page["nextCursor"], Value::Null);
}

#[test]
fn bad_queries_and_cursors_are_refused_with_a_code() {
    let app = start("refused");
    add(store(&app), "Um", BookFormat::Txt, &["um coração"]);
    let refused = |code: &str| Err(json!({ "code": code }));
    assert_eq!(ask(&app, "  ", Value::Null), refused("search_query_empty"));
    let long = "a".repeat(201);
    assert_eq!(
        ask(&app, &long, Value::Null),
        refused("search_query_too_long")
    );
    let unknown = new_id();
    let huge = "x".repeat(10_000);
    for cursor in ["", "abc", "0.1", unknown.as_str(), huge.as_str()] {
        assert_eq!(
            ask(&app, "coração", json!(cursor)),
            refused("invalid_cursor")
        );
    }
}

#[test]
fn the_command_is_denied_to_other_windows_and_origins() {
    let app = start("denied");
    let body = json!({ "query": "coração", "cursor": null });
    let other = app.open("other");
    let cmd = "search_library";
    assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, cmd, body.clone()));
    assert_denied_by_acl(app.invoke_from("https://example.com", &app.main(), cmd, body));
}

#[test]
fn the_app_indexes_in_the_background() {
    let dir = data_dir("library-search-background");
    let closed = Store::open(&dir).unwrap();
    let old = add(&closed, "Um", BookFormat::Txt, &["um coração"]);
    drop(closed);

    let app = TestApp::start(&dir);
    wait_until("indexed at start", || indexed(store(&app)).contains(&old));

    let file: &Path = &dir.join("Dois.txt");
    fs::write(file, "dois corações").unwrap();
    app.invoke("import_files", json!({ "paths": [file] }))
        .unwrap();
    wait_until("indexed after the import", || {
        indexed(store(&app)).len() == 2
    });

    app.invoke("remove_book", json!({ "bookId": old, "keepNotes": true }))
        .unwrap();
    wait_until("cleaned after the removal", || {
        !indexed(store(&app)).contains(&old)
    });
}

/// Times the search in 96 books made of the TXT files in `READYOMU_BOOKS`, whole and in
/// pages. Not part of the normal run:
/// cargo test --release -p readyomu --test library_search -- --ignored --nocapture
#[test]
#[ignore = "measurement, run by hand in release"]
fn measure_a_large_library() {
    let folder = std::env::var("READYOMU_BOOKS").expect("a folder with TXT files");
    let files = fs::read_dir(folder)
        .unwrap()
        .map(|file| file.unwrap().path());
    let texts: Vec<String> = files
        .map(|file| String::from_utf8_lossy(&fs::read(file).unwrap()).into_owned())
        .collect();
    for (name, chars) in [("whole", usize::MAX), ("pages", 2_500)] {
        let store = open(&format!("measure-{name}"));
        for n in 0..96 {
            let all: Vec<char> = texts[n % texts.len()].chars().collect();
            let parts: Vec<String> = all
                .chunks(chars.min(all.len()))
                .map(|part| part.iter().collect())
                .collect();
            let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
            add(&store, &format!("Livro {n:02}"), BookFormat::Txt, &parts);
        }
        measure(&store, &format!("{name}, no index"));
        let started = Instant::now();
        assert_eq!(sync(&store).unwrap(), 96);
        println!("{name}: indexed in {:?}", started.elapsed());
        measure(&store, &format!("{name}, indexed"));
    }
}

fn measure(store: &Store, name: &str) {
    for query in [
        "ornitorrinco",
        "coracao",
        "mente",
        "the",
        "olhos de ressaca",
        "Capitu",
        "whale",
        "zx",
    ] {
        let started = Instant::now();
        let (mut books, mut calls, mut cursor) = (0, 0, None);
        // As the window does: until a screenful of books.
        loop {
            let page = search(store, query, cursor.as_deref()).unwrap();
            books += page.books.len();
            calls += 1;
            cursor = page.next_cursor;
            if cursor.is_none() || books >= BOOKS_PER_PAGE {
                break;
            }
        }
        let elapsed = started.elapsed();
        println!("{name}, {query:?}: {books} books in {elapsed:?}, {calls} calls");
    }
}
