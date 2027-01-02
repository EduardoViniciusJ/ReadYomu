use std::{
    fs,
    path::{Path, PathBuf},
};

use readyomu_domain::{Arrival, BookFormat, BookStatus, Color, Location};
use readyomu_lib::store::{
    Added, Annotations, CanvasChanges, NewBook, NewBookmark, Position, Segment, Store, StoreError,
    TocEntry, migrations, new_id,
};
use rusqlite::Connection;

/// Empty data folder of one test, inside `target/`. Never the user's folder.
fn data_dir(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("store-{test}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn open(test: &str) -> Store {
    Store::open(&data_dir(test)).expect("store opens")
}

fn new_book(hash: &str, title: &str) -> NewBook {
    NewBook {
        id: new_id(),
        file_hash: hash.into(),
        format: BookFormat::Epub,
        title: title.into(),
        author: Some("Machado de Assis".into()),
        language: Some("pt".into()),
        page_count: None,
        has_cover: true,
        needs_ocr: false,
    }
}

fn add(store: &Store, hash: &str, title: &str) -> String {
    let book = new_book(hash, title);
    assert_eq!(store.library.add_book(&book).unwrap(), Added::New);
    book.id
}

/// Ids of the books of a collection.
fn books_in(store: &Store, id: &str) -> Vec<String> {
    let collections = store.library.collections().unwrap();
    let found = collections.into_iter().find(|found| found.id == id);
    found.expect("collection exists").book_ids
}

fn at(segment: u32, offset: u32) -> Location {
    Location { segment, offset }
}

fn position(location: Location) -> Position {
    Position {
        location,
        x: None,
        cfi: None,
        progress: 0.5,
    }
}

fn bookmark(book_id: &str, location: Location) -> NewBookmark<'_> {
    NewBookmark {
        book_id,
        location,
        x: None,
        cfi: None,
        quote: "It was the best of times",
        label: None,
    }
}

fn code<T: std::fmt::Debug>(result: Result<T, StoreError>) -> &'static str {
    result.expect_err("must fail").code()
}

// --- Opening (see also migrations.rs) ---

#[test]
fn creates_both_databases_from_nothing() {
    let dir = data_dir("create").join("missing").join("folder");
    let store = Store::open(&dir).unwrap();
    assert!(store.library.books().unwrap().is_empty());
    assert!(dir.join("readyomu.db").is_file());
    assert!(dir.join("content.db").is_file());
    assert!(!dir.join("backups").exists(), "nothing to back up yet");
}

#[test]
fn damaged_library_is_reported_and_never_replaced() {
    let dir = data_dir("damaged-library");
    let garbage = "not a database ".repeat(500);
    fs::write(dir.join("readyomu.db"), &garbage).unwrap();
    assert_eq!(code(Store::open(&dir)), "database_error");
    let after = fs::read_to_string(dir.join("readyomu.db")).unwrap();
    assert_eq!(after, garbage);
}

#[test]
fn content_of_another_version_or_damaged_is_rebuilt_and_the_library_stays() {
    let dir = data_dir("content-rebuilt");
    let store = Store::open(&dir).unwrap();
    let book = add(&store, "h1", "Dom Casmurro");
    let segment = Segment {
        text: "text".into(),
        ..Segment::default()
    };
    store.content.save(&book, 1, &[segment], &[]).unwrap();
    drop(store);

    let conn = Connection::open(dir.join("content.db")).unwrap();
    conn.pragma_update(None, "user_version", 999).unwrap();
    drop(conn);
    let store = Store::open(&dir).unwrap();
    assert_eq!(store.content.extractor_version(&book).unwrap(), None);
    assert_eq!(store.library.books().unwrap().len(), 1);
    drop(store);

    fs::write(dir.join("content.db"), "not a database ".repeat(500)).unwrap();
    let store = Store::open(&dir).unwrap();
    assert_eq!(store.content.extractor_version(&book).unwrap(), None);
    assert_eq!(store.library.books().unwrap().len(), 1);
}

/// A database as version 1 left it, with a row in every table.
fn version_1(dir: &Path) {
    let v1 = include_str!("../src/store/library_v1.sql");
    let path = dir.join("readyomu.db");
    let conn = migrations::open(&path, &dir.join("backups"), &[v1]).expect("version 1");
    conn.execute_batch(
        "INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at)
            VALUES ('book', 'h1', 'epub', 'Dom Casmurro', 'dom casmurro', 1, 2);
         INSERT INTO positions (book_id, segment, offset, cfi, progress, max_segment, max_offset,
            created_at, updated_at) VALUES ('book', 3, 10, 'epubcfi(/6/4)', 0.5, 4, 20, 1, 2);
         INSERT INTO bookmarks (id, book_id, segment, offset, quote, label, created_at, updated_at)
            VALUES ('mark', 'book', 1, 5, 'It was', 'Start', 1, 2);
         INSERT INTO collections (id, name, created_at, updated_at)
            VALUES ('shelf', 'Classics', 1, 2);
         INSERT INTO collection_books (collection_id, book_id, created_at, updated_at)
            VALUES ('shelf', 'book', 1, 2);",
    )
    .unwrap();
}

/// Every row of the version 1 tables, as text, without the columns added later.
fn version_1_rows(path: &Path) -> Vec<String> {
    let conn = Connection::open(path).unwrap();
    let mut rows = Vec::new();
    for table in [
        "books",
        "positions",
        "bookmarks",
        "collections",
        "collection_books",
    ] {
        let mut statement = conn.prepare(&format!("SELECT * FROM {table}")).unwrap();
        let names = statement.column_names().enumerate();
        let first =
            names.filter(|(_, name)| !["counted_progress", "x", "source_language"].contains(name));
        let columns: Vec<_> = first.map(|(i, _)| i).collect();
        let mut found = statement.query([]).unwrap();
        while let Some(row) = found.next().unwrap() {
            let value = |i| row.get::<_, rusqlite::types::Value>(i).unwrap();
            let values: Vec<_> = columns.iter().map(|i| value(*i)).collect();
            rows.push(format!("{table} {values:?}"));
        }
    }
    rows
}

#[test]
fn version_1_library_gets_highlights_and_notes_without_losing_anything() {
    let dir = data_dir("version-1");
    let path = dir.join("readyomu.db");
    version_1(&dir);
    let before = version_1_rows(&path);
    assert_eq!(before.len(), 5);

    let store = Store::open(&dir).unwrap();
    let saved = store.library.position("book").unwrap().unwrap();
    assert_eq!(saved.reached, at(4, 20));
    assert_eq!(books_in(&store, "shelf"), ["book"]);
    drop(store);
    assert_eq!(version_1_rows(&path), before);

    let conn = Connection::open(&path).unwrap();
    for table in ["highlights", "notes"] {
        let sql = format!("SELECT count(*) FROM {table}");
        let rows = conn.query_row(&sql, [], |row| row.get::<_, u32>(0));
        assert_eq!(rows.map_err(|error| error.to_string()), Ok(0), "{table}");
    }
    let backup = dir.join("backups/readyomu-v1.db");
    assert_eq!(version_1_rows(&backup), before);
}

/// The no-spoiler mode was dropped: version 5 takes its column out, after a
/// backup of version 4, and keeps the books.
#[test]
fn version_4_library_drops_the_no_spoiler_column_with_a_backup() {
    let dir = data_dir("version-4");
    let path = dir.join("readyomu.db");
    let versions = [
        include_str!("../src/store/library_v1.sql"),
        include_str!("../src/store/library_v2.sql"),
        include_str!("../src/store/library_v3.sql"),
        include_str!("../src/store/library_v4.sql"),
    ];
    let conn = migrations::open(&path, &dir.join("backups"), &versions).expect("version 4");
    conn.execute(
        "INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at,
            no_spoiler) VALUES ('book', 'h1', 'epub', 'Dom Casmurro', 'dom casmurro', 1, 2, 1)",
        [],
    )
    .unwrap();
    drop(conn);

    let store = Store::open(&dir).unwrap();
    assert_eq!(store.library.book("book").unwrap().title, "Dom Casmurro");
    drop(store);
    let conn = Connection::open(&path).unwrap();
    assert_eq!(user_version(&conn), 23);
    assert!(!has_column(&conn, "books", "no_spoiler"));
    let backup = Connection::open(dir.join("backups/readyomu-v4.db")).unwrap();
    let kept: (String, bool) = backup
        .query_row("SELECT title, no_spoiler FROM books", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .unwrap();
    assert_eq!(kept, ("Dom Casmurro".to_owned(), true));
}

#[test]
fn a_new_library_has_no_no_spoiler_column() {
    let dir = data_dir("new-v5");
    drop(Store::open(&dir).unwrap());
    let conn = Connection::open(dir.join("readyomu.db")).unwrap();
    assert_eq!(user_version(&conn), 23);
    assert!(!has_column(&conn, "books", "no_spoiler"));
}

/// Version 8 adds the canvas and touches nothing else.
#[test]
fn version_7_library_gets_the_canvas_with_a_backup() {
    let dir = data_dir("version-7");
    let path = dir.join("readyomu.db");
    let versions = [
        include_str!("../src/store/library_v1.sql"),
        include_str!("../src/store/library_v2.sql"),
        include_str!("../src/store/library_v3.sql"),
        include_str!("../src/store/library_v4.sql"),
        include_str!("../src/store/library_v5.sql"),
        include_str!("../src/store/library_v6.sql"),
        include_str!("../src/store/library_v7.sql"),
    ];
    let conn = migrations::open(&path, &dir.join("backups"), &versions).expect("version 7");
    conn.execute_batch(
        "INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at)
            VALUES ('book', 'h1', 'epub', 'Dom Casmurro', 'dom casmurro', 1, 2);
         INSERT INTO notes (id, book_id, body, created_at, updated_at)
            VALUES ('note', 'book', 'Minha nota', 1, 2);",
    )
    .unwrap();
    drop(conn);

    let store = Store::open(&dir).unwrap();
    assert_eq!(store.library.note("note").unwrap().body, "Minha nota");
    drop(store);
    let conn = Connection::open(&path).unwrap();
    assert_eq!(user_version(&conn), 23);
    for table in ["canvas_nodes", "canvas_edges", "canvas_backgrounds"] {
        assert!(has_column(&conn, table, "book_id"), "{table}");
    }
    let backup = Connection::open(dir.join("backups/readyomu-v7.db")).unwrap();
    assert_eq!(user_version(&backup), 7);
}

/// A library at version 9, with a canvas.
fn version_9_library(dir: &Path) -> Connection {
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
    ];
    let path = dir.join("readyomu.db");
    let conn = migrations::open(&path, &dir.join("backups"), &versions).expect("version 9");
    conn.execute_batch(
        "INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at)
            VALUES ('book', 'h1', 'epub', 'Dom Casmurro', 'dom casmurro', 1, 2);
         INSERT INTO canvas_nodes (id, book_id, kind, x, y, w, h, body, color, created_at, updated_at)
            VALUES ('card', 'book', 'text', 1, 2, 300, 200, 'Capitu', 'pink', 1, 2);",
    )
    .unwrap();
    conn
}

/// The first builds with the canvas had no color of the board, and took libraries to
/// version 9 without its table.
#[test]
fn version_9_library_without_board_colors_gets_them_and_keeps_its_cards() {
    let dir = data_dir("version-9-old");
    let conn = version_9_library(&dir);
    conn.execute_batch("DROP TABLE canvas_backgrounds").unwrap();
    drop(conn);

    let store = Store::open(&dir).unwrap();
    assert_eq!(store.library.canvas_background("book").unwrap(), None);
    let changes = CanvasChanges {
        background: Some(Color::from_hex("#a0b1c2")),
        ..CanvasChanges::default()
    };
    store.library.save_canvas("book", &changes).unwrap();
    let saved = store.library.canvas_background("book").unwrap();
    assert_eq!(saved, Color::from_hex("#a0b1c2"));
    assert_eq!(store.library.book("book").unwrap().title, "Dom Casmurro");
    assert_eq!(
        store.library.canvas_nodes("book").unwrap()[0].body,
        "Capitu"
    );
    drop(store);
    let conn = Connection::open(dir.join("readyomu.db")).unwrap();
    assert_eq!(user_version(&conn), 23);
    assert!(dir.join("backups/readyomu-v9.db").is_file());
}

/// What versions 11 to 20 bring is only added next to what was there: new tables, and
/// new columns after the ones the cards had.
#[test]
fn version_10_changes_nothing_in_a_library_with_board_colors() {
    let dir = data_dir("version-9-new");
    let conn = version_9_library(&dir);
    conn.execute_batch("INSERT INTO canvas_backgrounds VALUES ('book', '#a0b1c2')")
        .unwrap();
    let before = schema(&conn);
    conn.execute_batch(include_str!("../src/store/library_v10.sql"))
        .unwrap();
    assert_eq!(schema(&conn), before);
    let card = columns(&conn, "canvas_nodes");
    let points_to = references(&conn, "canvas_nodes");
    assert_eq!(points_to.len(), 4);
    let checks = checks(&conn, "canvas_nodes");
    drop(conn);

    let store = Store::open(&dir).unwrap();
    let kept = store.library.canvas_background("book").unwrap();
    assert_eq!(kept, Color::from_hex("#a0b1c2"));
    assert_eq!(store.library.canvas_nodes("book").unwrap().len(), 1);
    drop(store);
    let conn = Connection::open(dir.join("readyomu.db")).unwrap();
    assert_eq!(user_version(&conn), 23);
    let mut after = without_later_columns(schema(&conn));
    // The memory of version 14, the passages read of version 15, the edits of the AI of
    // version 16 and the names of the colors of version 17 have their own tests
    // (`memory.rs`, `study.rs`, `ai_edits.rs` and `color_names.rs`), as the saved words of version 20 (`vocabulary.rs`)
    // and what is said in the chats, of version 23 (`ai_messages.rs`).
    let new = [
        "canvas_strokes",
        "pdf_views",
        "canvas_images",
        "canvas_nodes_by_image",
        "memor",
        "reading_passages",
        "ai_edits",
        // Made by SQLite for the ids of `ai_edits`, which are never used again.
        "sqlite_sequence",
        "highlight_color_names",
        "side_places",
        "book_citation",
        "vocab",
        "ai_messages",
    ];
    after.retain(|(name, _)| !new.iter().any(|new| name.contains(new)));
    for (name, sql) in &mut after {
        if ["positions", "bookmarks"].contains(&name.as_str()) {
            let whole = sql.take().unwrap();
            let old = whole.replacen(", x INTEGER", "", 1);
            assert_ne!(old, whole, "{name} got its column");
            *sql = Some(old);
        }
    }
    let others = |all: Vec<(String, Option<String>)>| -> Vec<_> {
        let others = all.into_iter().filter(|(name, _)| name != "canvas_nodes");
        others.collect()
    };
    assert_eq!(others(after), others(before));
    let card_now = columns(&conn, "canvas_nodes");
    assert_eq!(card_now[..card.len()], card);
    // The old ones as they were, with the same ON DELETE; only the picture may be new.
    let mut points_to_now = references(&conn, "canvas_nodes");
    points_to_now.retain(|reference| reference[1] != "image_id");
    assert_eq!(points_to_now, points_to);
    assert_eq!(self::checks(&conn, "canvas_nodes"), checks);
}

#[test]
fn version_10_library_gets_the_drawings_with_a_backup() {
    let dir = data_dir("version-10");
    let path = dir.join("readyomu.db");
    drop(version_9_library(&dir));
    let conn = Connection::open(&path).unwrap();
    conn.execute_batch(include_str!("../src/store/library_v10.sql"))
        .unwrap();
    conn.pragma_update(None, "user_version", 10).unwrap();
    drop(conn);

    let store = Store::open(&dir).unwrap();
    assert_eq!(store.library.book("book").unwrap().title, "Dom Casmurro");
    let cards = store.library.canvas_nodes("book").unwrap();
    assert_eq!(cards[0].body, "Capitu");
    drop(store);
    let conn = Connection::open(&path).unwrap();
    assert_eq!(user_version(&conn), 23);
    assert!(has_column(&conn, "canvas_strokes", "book_id"));
    let backup = Connection::open(dir.join("backups/readyomu-v10.db")).unwrap();
    assert_eq!(user_version(&backup), 10);
    assert!(!has_column(&backup, "canvas_strokes", "book_id"));
}

#[test]
fn version_11_library_gets_the_pages_of_the_pdfs_with_a_backup() {
    let dir = data_dir("version-11");
    let path = dir.join("readyomu.db");
    let conn = version_9_library(&dir);
    conn.execute_batch(include_str!("../src/store/library_v10.sql"))
        .unwrap();
    conn.execute_batch(include_str!("../src/store/library_v11.sql"))
        .unwrap();
    conn.execute_batch(
        "INSERT INTO canvas_strokes (id, book_id, tool, size, points, point_count, drawn_at, created_at, updated_at)
            VALUES ('stroke', 'book', 'pen', 4, '[1,2,3,4]', 2, 1, 1, 1);
         INSERT INTO positions (book_id, segment, offset, progress, max_segment, max_offset, created_at, updated_at)
            VALUES ('book', 3, 250, 0.5, 3, 900, 1, 2);
         INSERT INTO bookmarks (id, book_id, segment, offset, quote, created_at, updated_at)
            VALUES ('mark', 'book', 3, 250, 'Capitu', 1, 2);",
    )
    .unwrap();
    conn.pragma_update(None, "user_version", 11).unwrap();
    drop(conn);

    let store = Store::open(&dir).unwrap();
    let saved = store.library.position("book").unwrap().unwrap();
    assert_eq!(
        (saved.position.location, saved.position.x),
        (at(3, 250), None)
    );
    assert_eq!(saved.reached, at(3, 900));
    let marks = store.library.bookmarks("book").unwrap();
    assert_eq!((marks[0].quote.as_str(), marks[0].x), ("Capitu", None));
    assert_eq!(store.library.pdf_view("book").unwrap(), None);
    drop(store);
    let conn = Connection::open(&path).unwrap();
    assert_eq!(user_version(&conn), 23);
    let strokes =
        "SELECT COUNT(*) FROM canvas_strokes WHERE id = 'stroke' AND points = '[1,2,3,4]'";
    let kept: u32 = conn.query_row(strokes, [], |row| row.get(0)).unwrap();
    assert_eq!(kept, 1);
    let backup = Connection::open(dir.join("backups/readyomu-v11.db")).unwrap();
    assert_eq!(user_version(&backup), 11);
    assert!(!has_column(&backup, "pdf_views", "book_id"));
    assert!(!has_column(&backup, "positions", "x"));
}

/// Version 13 adds the pictures, the pages and the shapes, and touches no card.
#[test]
fn version_12_library_gets_the_pictures_with_a_backup() {
    let dir = data_dir("version-12");
    let path = dir.join("readyomu.db");
    drop(version_9_library(&dir));
    let conn = Connection::open(&path).unwrap();
    for version in [
        include_str!("../src/store/library_v10.sql"),
        include_str!("../src/store/library_v11.sql"),
        include_str!("../src/store/library_v12.sql"),
    ] {
        conn.execute_batch(version).unwrap();
    }
    conn.pragma_update(None, "user_version", 12).unwrap();
    conn.execute_batch(
        "INSERT INTO canvas_strokes (id, book_id, tool, size, points, point_count, drawn_at,
            created_at, updated_at) VALUES ('stroke', 'book', 'pen', 4, '[1.0,2.0]', 1, 1, 1, 2)",
    )
    .unwrap();
    drop(conn);

    let store = Store::open(&dir).unwrap();
    assert_eq!(store.library.book("book").unwrap().title, "Dom Casmurro");
    let cards = store.library.canvas_nodes("book").unwrap();
    assert_eq!((cards.len(), cards[0].body.as_str()), (1, "Capitu"));
    assert_eq!(store.library.canvas_strokes("book").unwrap().len(), 1);
    drop(store);
    let new = ["image_id", "segment", "offset", "anchor", "shape"];
    let conn = Connection::open(&path).unwrap();
    assert_eq!(user_version(&conn), 23);
    assert!(has_column(&conn, "canvas_images", "book_id"));
    for column in new {
        assert!(has_column(&conn, "canvas_nodes", column), "{column}");
        let sql = format!("SELECT count({column}) FROM canvas_nodes");
        let filled = conn.query_row(&sql, [], |row| row.get::<_, u32>(0));
        assert_eq!(filled.unwrap(), 0, "{column}");
    }
    let backup = Connection::open(dir.join("backups/readyomu-v12.db")).unwrap();
    assert_eq!(user_version(&backup), 12);
    assert!(!has_column(&backup, "canvas_images", "book_id"));
}

/// Version 14 only adds the memory of the AI.
#[test]
fn version_13_library_gets_the_memory_with_a_backup() {
    let dir = data_dir("version-13");
    let path = dir.join("readyomu.db");
    let conn = version_9_library(&dir);
    for sql in [
        include_str!("../src/store/library_v10.sql"),
        include_str!("../src/store/library_v11.sql"),
        include_str!("../src/store/library_v12.sql"),
        include_str!("../src/store/library_v13.sql"),
    ] {
        conn.execute_batch(sql).unwrap();
    }
    conn.execute_batch(
        "INSERT INTO canvas_strokes (id, book_id, tool, size, points, point_count, drawn_at, created_at, updated_at)
            VALUES ('stroke', 'book', 'pen', 4, '[1,2,3,4]', 2, 1, 1, 1);
         INSERT INTO pdf_views (book_id, crop_margins, split_pages, turn, page_turns, created_at, updated_at)
            VALUES ('book', 1, 0, 90, '[]', 1, 2);
         INSERT INTO bookmarks (id, book_id, segment, offset, quote, x, created_at, updated_at)
            VALUES ('mark', 'book', 3, 250, 'Capitu', 400, 1, 2);
         INSERT INTO canvas_images (id, book_id, kind, width, height, bytes, created_at)
            VALUES ('photo', 'book', 'png', 4, 3, 9, 1);
         UPDATE canvas_nodes SET kind = 'image', image_id = 'photo';",
    )
    .unwrap();
    conn.pragma_update(None, "user_version", 13).unwrap();
    let before = schema(&conn);
    drop(conn);

    let store = Store::open(&dir).unwrap();
    let library = &store.library;
    assert_eq!(library.book("book").unwrap().title, "Dom Casmurro");
    let marks = library.bookmarks("book").unwrap();
    assert_eq!((marks[0].quote.as_str(), marks[0].x), ("Capitu", Some(400)));
    assert!(library.pdf_view("book").unwrap().is_some());
    let cards = library.canvas_nodes("book").unwrap();
    assert_eq!(cards[0].image_id.as_deref(), Some("photo"));
    assert_eq!(library.book_memories("book").unwrap(), []);
    assert!(library.is_user_memory_on().unwrap());
    let saved = library.save_book_memory("book", "Who is Capitu?", None);
    assert!(saved.unwrap().saved);
    drop(store);

    let conn = Connection::open(&path).unwrap();
    assert_eq!(user_version(&conn), 23);
    let mut after = without_later_columns(schema(&conn));
    let new = [
        "memor",
        "reading_passages",
        "ai_edits",
        "sqlite_sequence",
        "highlight_color_names",
        "side_places",
        "book_citation",
        "vocab",
        "ai_messages",
    ];
    after.retain(|(name, _)| !new.iter().any(|new| name.contains(new)));
    assert_eq!(after, before);
    let strokes = "SELECT COUNT(*) FROM canvas_strokes WHERE id = 'stroke'";
    let kept: u32 = conn.query_row(strokes, [], |row| row.get(0)).unwrap();
    assert_eq!(kept, 1);
    let backup = Connection::open(dir.join("backups/readyomu-v13.db")).unwrap();
    assert_eq!(user_version(&backup), 13);
    assert!(!has_column(&backup, "book_memories", "book_id"));
}

/// Version 16 only adds the edits of the AI: what was there has none.
#[test]
fn version_15_library_gets_the_edits_of_the_ai_with_a_backup() {
    let dir = data_dir("version-15");
    let path = dir.join("readyomu.db");
    let conn = version_9_library(&dir);
    for sql in [
        include_str!("../src/store/library_v10.sql"),
        include_str!("../src/store/library_v11.sql"),
        include_str!("../src/store/library_v12.sql"),
        include_str!("../src/store/library_v13.sql"),
        include_str!("../src/store/library_v14.sql"),
        include_str!("../src/store/library_v15.sql"),
    ] {
        conn.execute_batch(sql).unwrap();
    }
    conn.execute_batch(
        "INSERT INTO notes (id, book_id, body, source, created_at, updated_at)
            VALUES ('kept', 'book', 'Olhos de ressaca', 'ai', 1, 2);",
    )
    .unwrap();
    conn.pragma_update(None, "user_version", 15).unwrap();
    let before = schema(&conn);
    drop(conn);

    let store = Store::open(&dir).unwrap();
    let note = store.library.note("kept").unwrap();
    assert_eq!(
        (note.body.as_str(), note.updated_at),
        ("Olhos de ressaca", 2)
    );
    assert!(store.library.last_note_edits("book").unwrap().is_empty());
    drop(store);

    let conn = Connection::open(&path).unwrap();
    assert_eq!(user_version(&conn), 23);
    assert!(has_column(&conn, "ai_edits", "note_id"));
    let mut after = without_later_columns(schema(&conn));
    let new = [
        "ai_edits",
        "sqlite_sequence",
        "highlight_color_names",
        "side_places",
        "book_citation",
        "vocab",
        "ai_messages",
    ];
    after.retain(|(name, _)| !new.iter().any(|new| name.contains(new)));
    assert_eq!(after, before);
    let backup = Connection::open(dir.join("backups/readyomu-v15.db")).unwrap();
    assert_eq!(user_version(&backup), 15);
    assert!(!has_column(&backup, "ai_edits", "note_id"));
}

/// A later version only adds where the second side of the split screen is.
#[test]
fn version_15_library_gets_the_second_side_with_a_backup() {
    let dir = data_dir("version-15-side");
    let path = dir.join("readyomu.db");
    let conn = version_9_library(&dir);
    for sql in [
        include_str!("../src/store/library_v10.sql"),
        include_str!("../src/store/library_v11.sql"),
        include_str!("../src/store/library_v12.sql"),
        include_str!("../src/store/library_v13.sql"),
        include_str!("../src/store/library_v14.sql"),
        include_str!("../src/store/library_v15.sql"),
    ] {
        conn.execute_batch(sql).unwrap();
    }
    conn.execute_batch(
        "INSERT INTO positions (book_id, segment, offset, progress, x, max_segment, max_offset, created_at, updated_at)
            VALUES ('book', 3, 250, 0.5, 400, 3, 900, 1, 2);
         INSERT INTO reading_passages (book_id, start_segment, start_offset, end_segment, end_offset,
            advanced, started_at, ended_at) VALUES ('book', 3, 0, 3, 900, 1, 1, 2);",
    )
    .unwrap();
    conn.pragma_update(None, "user_version", 15).unwrap();
    let before = schema(&conn);
    drop(conn);

    let store = Store::open(&dir).unwrap();
    assert_eq!(store.library.book("book").unwrap().title, "Dom Casmurro");
    let saved = store.library.position("book").unwrap().unwrap();
    assert_eq!(
        (saved.position.location, saved.position.x, saved.reached),
        (at(3, 250), Some(400), at(3, 900))
    );
    drop(store);

    let conn = Connection::open(&path).unwrap();
    assert_eq!(user_version(&conn), 23);
    let others = [
        "ai_edits",
        "sqlite_sequence",
        "highlight_color_names",
        "book_citation",
        "vocab",
        "ai_messages",
    ];
    let (new, old): (Vec<_>, Vec<_>) = without_later_columns(schema(&conn))
        .into_iter()
        .filter(|(name, _)| !others.iter().any(|other| name.contains(other)))
        .partition(|(name, _)| name.contains("side_places"));
    assert_eq!(old, before);
    assert!(!new.is_empty(), "the table exists");
    let count = |table: &str| -> u32 {
        let sql = format!("SELECT count(*) FROM {table}");
        conn.query_row(&sql, [], |row| row.get(0)).unwrap()
    };
    assert_eq!((count("side_places"), count("reading_passages")), (0, 1));
    let backup = Connection::open(dir.join("backups/readyomu-v15.db")).unwrap();
    assert_eq!(user_version(&backup), 15);
    assert_eq!(schema(&backup), before);
}

/// Version 22 only tells who made each card and who placed it: the old ones are the user's.
#[test]
fn version_21_library_tells_the_cards_of_the_ai_apart_with_a_backup() {
    let dir = data_dir("version-21");
    let path = dir.join("readyomu.db");
    let conn = version_9_library(&dir);
    for sql in [
        include_str!("../src/store/library_v10.sql"),
        include_str!("../src/store/library_v11.sql"),
        include_str!("../src/store/library_v12.sql"),
        include_str!("../src/store/library_v13.sql"),
        include_str!("../src/store/library_v14.sql"),
        include_str!("../src/store/library_v15.sql"),
        include_str!("../src/store/library_v16.sql"),
        include_str!("../src/store/library_v17.sql"),
        include_str!("../src/store/library_v18.sql"),
        include_str!("../src/store/library_v19.sql"),
        include_str!("../src/store/library_v20.sql"),
        include_str!("../src/store/library_v21.sql"),
    ] {
        conn.execute_batch(sql).unwrap();
    }
    conn.pragma_update(None, "user_version", 21).unwrap();
    let before = schema(&conn);
    drop(conn);

    let store = Store::open(&dir).unwrap();
    let cards = store.library.canvas_nodes("book").unwrap();
    assert_eq!((cards.len(), cards[0].body.as_str()), (1, "Capitu"));
    drop(store);

    let conn = Connection::open(&path).unwrap();
    assert_eq!(user_version(&conn), 23);
    for (column, of_user) in [
        ("source", "source = 'user'"),
        ("ai_place", "ai_place IS NULL"),
    ] {
        assert!(has_column(&conn, "canvas_nodes", column), "{column}");
        let sql = format!("SELECT count(*) FROM canvas_nodes WHERE {of_user}");
        let users: u32 = conn.query_row(&sql, [], |row| row.get(0)).unwrap();
        assert_eq!(users, 1, "{column}");
    }
    let after = without_later_chats(schema(&conn));
    assert_eq!(but_the_cards(&after), but_the_cards(&before));
    let backup = Connection::open(dir.join("backups/readyomu-v21.db")).unwrap();
    assert_eq!(user_version(&backup), 21);
    assert_eq!(schema(&backup), before);
}

/// Everything but the table of the cards, which got the new columns, and the messages of
/// the chats, which came in version 23.
fn but_the_cards(schema: &[(String, Option<String>)]) -> Vec<&(String, Option<String>)> {
    let others = schema
        .iter()
        .filter(|(name, _)| name != "canvas_nodes" && !name.contains("ai_messages"));
    others.collect()
}

/// The schema as it was before version 21 gave the books the language the user says, and
/// version 22 told the cards of the AI apart, and version 23 kept what a chat remembers.
fn without_later_columns(
    mut schema: Vec<(String, Option<String>)>,
) -> Vec<(String, Option<String>)> {
    for (name, sql) in &mut schema {
        if name == "books" {
            let whole = sql.take().unwrap();
            let old = whole.replacen(", source_language TEXT", "", 1);
            assert_ne!(old, whole, "books got its column");
            *sql = Some(old);
        }
        if name == "canvas_nodes" {
            let whole = sql.take().unwrap();
            let new = ", source TEXT NOT NULL DEFAULT 'user', ai_place TEXT";
            let old = whole.replacen(new, "", 1);
            assert_ne!(old, whole, "the cards got their columns");
            *sql = Some(old);
        }
    }
    without_later_chats(schema)
}

fn without_later_chats(mut schema: Vec<(String, Option<String>)>) -> Vec<(String, Option<String>)> {
    let chats = schema.iter_mut().find(|(name, _)| name == "ai_chats");
    let sql = &mut chats.expect("the chats").1;
    let whole = sql.take().unwrap();
    let old = whole.replacen(", remembers_from INTEGER", "", 1);
    assert_ne!(old, whole, "the chats got their column");
    *sql = Some(old);
    schema
}

/// Name, type, whether it must be there, default and place in the key, in order.
fn columns(conn: &Connection, table: &str) -> Vec<(String, String, bool, Option<String>, u32)> {
    let sql = "SELECT name, type, \"notnull\", dflt_value, pk FROM pragma_table_info(?1)";
    let mut query = conn.prepare(sql).unwrap();
    let rows = query.query_map([table], |row| {
        let (name, kind, required) = (row.get(0)?, row.get(1)?, row.get(2)?);
        Ok((name, kind, required, row.get(3)?, row.get(4)?))
    });
    rows.unwrap().collect::<Result<_, _>>().unwrap()
}

/// Table, column, column there, ON UPDATE, ON DELETE and MATCH of each reference, sorted.
fn references(conn: &Connection, table: &str) -> Vec<[String; 6]> {
    let sql = "SELECT \"table\", \"from\", \"to\", on_update, on_delete, \"match\"
         FROM pragma_foreign_key_list(?1) ORDER BY \"from\"";
    let mut query = conn.prepare(sql).unwrap();
    let rows = query.query_map([table], |row| {
        let text = |at: usize| row.get::<_, String>(at);
        Ok([text(0)?, text(1)?, text(2)?, text(3)?, text(4)?, text(5)?])
    });
    rows.unwrap().collect::<Result<_, _>>().unwrap()
}

/// Every CHECK in the SQL of a table, without its comments. SQLite has no list of them.
fn checks(conn: &Connection, table: &str) -> Vec<String> {
    let sql = "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?1";
    let sql: String = conn.query_row(sql, [table], |row| row.get(0)).unwrap();
    let lines = sql.lines().map(|line| line.split("--").next().unwrap());
    let sql = lines.collect::<Vec<_>>().join(" ").to_uppercase();
    let starts = sql.match_indices("CHECK").map(|(at, _)| &sql[at..]);
    let whole = |text: &str| {
        let mut depth = 0;
        let end = text.find(|char| {
            depth += i32::from(char == '(') - i32::from(char == ')');
            char == ')' && depth == 0
        });
        text[..=end.expect("a closed CHECK")].to_owned()
    };
    starts.map(whole).collect()
}

fn schema(conn: &Connection) -> Vec<(String, Option<String>)> {
    let mut query = conn
        .prepare("SELECT name, sql FROM sqlite_master ORDER BY name")
        .unwrap();
    let rows = query.query_map([], |row| Ok((row.get(0)?, row.get(1)?)));
    rows.unwrap().collect::<Result<_, _>>().unwrap()
}

fn user_version(conn: &Connection) -> u32 {
    conn.query_row("PRAGMA user_version", [], |row| row.get(0))
        .unwrap()
}

fn has_column(conn: &Connection, table: &str, column: &str) -> bool {
    let sql = "SELECT COUNT(*) FROM pragma_table_info(?1) WHERE name = ?2";
    let count: u32 = conn
        .query_row(sql, [table, column], |row| row.get(0))
        .unwrap();
    count > 0
}

// --- Books ---

#[test]
fn book_is_saved_and_read_back_after_reopening() {
    let dir = data_dir("book");
    let store = Store::open(&dir).unwrap();
    let id = add(&store, "h1", "Dom Casmurro");
    drop(store);

    let store = Store::open(&dir).unwrap();
    let book = store.library.book(&id).unwrap();
    assert_eq!(book.id, id);
    assert_eq!(book.title, "Dom Casmurro");
    assert_eq!(book.author.as_deref(), Some("Machado de Assis"));
    assert_eq!(book.language.as_deref(), Some("pt"));
    assert_eq!(book.format, BookFormat::Epub);
    assert_eq!(book.status, BookStatus::Unread);
    assert_eq!(book.progress, 0.0);
    assert_eq!(book.last_opened_at, None);
    assert!(book.has_cover && !book.needs_ocr && !book.removed);
    assert!(book.created_at > 1_700_000_000_000, "milliseconds in UTC");
    assert_eq!(store.library.books().unwrap(), [book]);
}

#[test]
fn books_are_listed_by_title_without_accents() {
    let store = open("sorted");
    for (hash, title) in [("1", "Zebra"), ("2", "Água Viva"), ("3", "bola")] {
        add(&store, hash, title);
    }
    let books = store.library.books().unwrap();
    let titles: Vec<_> = books.iter().map(|book| book.title.as_str()).collect();
    assert_eq!(titles, ["Água Viva", "bola", "Zebra"]);
}

#[test]
fn the_same_file_is_not_added_twice() {
    let store = open("duplicate");
    let id = add(&store, "h1", "Dom Casmurro");
    let again = store.library.add_book(&new_book("h1", "Other title"));
    assert_eq!(again.unwrap(), Added::AlreadyThere(id));
    let books = store.library.books().unwrap();
    assert_eq!(books.len(), 1);
    assert_eq!(books[0].title, "Dom Casmurro");
}

#[test]
fn status_and_last_reading_are_updated() {
    let store = open("status");
    let id = add(&store, "h1", "Dom Casmurro");
    store.library.set_status(&id, BookStatus::Finished).unwrap();
    store.library.mark_opened(&id).unwrap();
    let book = store.library.book(&id).unwrap();
    assert_eq!(book.status, BookStatus::Finished);
    assert!(book.last_opened_at.is_some());
}

#[test]
fn unknown_book_is_not_found() {
    let store = open("unknown-book");
    let library = &store.library;
    assert_eq!(code(library.book("x")), "not_found");
    assert_eq!(code(library.mark_opened("x")), "not_found");
    assert_eq!(
        code(library.set_status("x", BookStatus::Reading)),
        "not_found"
    );
    assert_eq!(code(store.remove_book("x", Annotations::Keep)), "not_found");
    assert_eq!(
        code(store.remove_book("x", Annotations::Delete)),
        "not_found"
    );
    assert_eq!(
        code(library.save_position("x", &position(at(0, 0)), None, Arrival::Reading)),
        "not_found"
    );
    assert_eq!(
        code(library.add_bookmark(&bookmark("x", at(0, 0)))),
        "not_found"
    );
}

/// A book with position, bookmark, collection and text.
fn annotated(store: &Store) -> (String, String) {
    let id = add(store, "h1", "Dom Casmurro");
    let library = &store.library;
    library
        .save_position(&id, &position(at(3, 10)), Some(at(3, 10)), Arrival::Reading)
        .unwrap();
    library.add_bookmark(&bookmark(&id, at(1, 5))).unwrap();
    let collection = library.create_collection("Classics").unwrap();
    library.add_to_collection(&collection, &id).unwrap();
    let segment = Segment {
        text: "text".into(),
        ..Segment::default()
    };
    store.content.save(&id, 1, &[segment], &[]).unwrap();
    (id, collection)
}

#[test]
fn removed_book_leaves_the_library_and_comes_back_with_its_annotations() {
    let store = open("remove-keep");
    let (id, collection) = annotated(&store);
    let library = &store.library;
    store.remove_book(&id, Annotations::Keep).unwrap();

    assert!(library.books().unwrap().is_empty());
    assert!(books_in(&store, &collection).is_empty());
    assert!(library.book(&id).unwrap().removed);
    assert_eq!(store.content.extractor_version(&id).unwrap(), None);
    assert_eq!(
        code(store.remove_book(&id, Annotations::Keep)),
        "not_found",
        "already removed"
    );

    let again = NewBook {
        needs_ocr: true,
        has_cover: false,
        ..new_book("h1", "Dom Casmurro")
    };
    assert_eq!(
        library.add_book(&again).unwrap(),
        Added::Restored(id.clone())
    );
    let book = library.book(&id).unwrap();
    assert!(!book.removed);
    assert!(book.needs_ocr && !book.has_cover, "what the new import saw");
    assert_eq!(library.position(&id).unwrap().unwrap().reached, at(3, 10));
    assert_eq!(library.bookmarks(&id).unwrap().len(), 1);
    assert_eq!(books_in(&store, &collection), [id]);
}

#[test]
fn removing_with_the_annotations_deletes_everything() {
    let store = open("remove-delete");
    let (id, collection) = annotated(&store);
    let library = &store.library;
    store.remove_book(&id, Annotations::Delete).unwrap();

    assert_eq!(code(library.book(&id)), "not_found");
    assert_eq!(store.content.extractor_version(&id).unwrap(), None);
    assert_eq!(
        library.add_book(&new_book("h1", "Again")).unwrap(),
        Added::New
    );
    assert!(library.position(&id).unwrap().is_none());
    assert!(library.bookmarks(&id).unwrap().is_empty());
    assert!(books_in(&store, &collection).is_empty());
}

#[test]
fn annotations_of_a_removed_book_can_still_be_deleted() {
    let store = open("remove-twice");
    let (id, _) = annotated(&store);
    store.remove_book(&id, Annotations::Keep).unwrap();
    store.remove_book(&id, Annotations::Delete).unwrap();
    assert_eq!(code(store.library.book(&id)), "not_found");
}

// --- Positions ---

#[test]
fn position_is_saved_and_read_back() {
    let store = open("position");
    let id = add(&store, "h1", "Dom Casmurro");
    assert_eq!(store.library.position(&id).unwrap(), None);

    let saved = Position {
        location: at(4, 120),
        x: None,
        cfi: Some("epubcfi(/6/10!/4/2)".into()),
        progress: 0.25,
    };
    store
        .library
        .save_position(&id, &saved, Some(at(4, 200)), Arrival::Reading)
        .unwrap();
    let read = store.library.position(&id).unwrap().unwrap();
    assert_eq!(read.position, saved);
    assert_eq!(read.reached, at(4, 200));
    assert_eq!(store.library.book(&id).unwrap().progress, 0.25);
}

#[test]
fn how_far_the_user_read_never_goes_back() {
    let store = open("reached");
    let id = add(&store, "h1", "Dom Casmurro");
    let save = |location, reached| {
        store
            .library
            .save_position(&id, &position(location), reached, Arrival::Reading)
            .unwrap();
        store.library.position(&id).unwrap().unwrap()
    };
    // A jump (no `reached`) moves the position but unlocks nothing.
    assert_eq!(save(at(9, 0), None).reached, at(0, 0));
    assert_eq!(save(at(2, 500), Some(at(2, 500))).reached, at(2, 500));
    // Smaller segment with a bigger offset, then smaller offset.
    assert_eq!(save(at(1, 900), Some(at(1, 900))).reached, at(2, 500));
    assert_eq!(save(at(2, 100), Some(at(2, 100))).reached, at(2, 500));
    // Bigger segment with a smaller offset goes forward as a pair.
    assert_eq!(save(at(3, 1), Some(at(3, 1))).reached, at(3, 1));
    let last = save(at(0, 7), None);
    assert_eq!(last.position.location, at(0, 7));
    assert_eq!(last.reached, at(3, 1));
}

#[test]
fn progress_out_of_range_is_refused() {
    let store = open("progress");
    let id = add(&store, "h1", "Dom Casmurro");
    for progress in [-0.1, 1.1, f64::NAN, f64::INFINITY] {
        let invalid = Position {
            progress,
            ..position(at(0, 0))
        };
        let result = store
            .library
            .save_position(&id, &invalid, None, Arrival::Reading);
        assert_eq!(code(result), "invalid_value", "{progress}");
    }
    assert_eq!(store.library.position(&id).unwrap(), None);
}

// --- Bookmarks ---

#[test]
fn bookmarks_are_listed_in_reading_order_edited_and_deleted() {
    let store = open("bookmarks");
    let id = add(&store, "h1", "Dom Casmurro");
    let library = &store.library;
    let late = library.add_bookmark(&bookmark(&id, at(10, 0))).unwrap().id;
    let early = library.add_bookmark(&bookmark(&id, at(2, 50))).unwrap().id;

    let listed = library.bookmarks(&id).unwrap();
    assert_eq!([&listed[0].id, &listed[1].id], [&early, &late]);
    assert_eq!(listed[0].location, at(2, 50));
    assert_eq!(listed[0].quote, "It was the best of times");
    assert_eq!(listed[0].label, None);

    library
        .set_bookmark_label(&early, Some("Favorite"))
        .unwrap();
    library.delete_bookmark(&id, &late).unwrap();
    let listed = library.bookmarks(&id).unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].label.as_deref(), Some("Favorite"));

    assert_eq!(code(library.delete_bookmark(&id, &late)), "not_found");
    assert_eq!(code(library.set_bookmark_label(&late, None)), "not_found");
}

// --- Collections ---

#[test]
fn collections_are_created_renamed_and_deleted_without_deleting_books() {
    let store = open("collections");
    let library = &store.library;
    let book = add(&store, "h1", "Dom Casmurro");
    let id = library.create_collection("  Zen  ").unwrap();
    library.create_collection("Água").unwrap();
    library.add_to_collection(&id, &book).unwrap();
    library.add_to_collection(&id, &book).unwrap();
    assert_eq!(
        books_in(&store, &id).as_slice(),
        std::slice::from_ref(&book)
    );

    let names = || -> Vec<String> {
        let list = library.collections().unwrap();
        list.into_iter().map(|collection| collection.name).collect()
    };
    assert_eq!(names(), ["Água", "Zen"]);
    library.rename_collection(&id, "Classics").unwrap();
    assert_eq!(names(), ["Água", "Classics"]);

    library.remove_from_collection(&id, &book).unwrap();
    assert!(books_in(&store, &id).is_empty());
    library.add_to_collection(&id, &book).unwrap();
    library.delete_collection(&id).unwrap();
    assert_eq!(names(), ["Água"]);
    assert_eq!(library.books().unwrap().len(), 1);
}

#[test]
fn invalid_collection_changes_are_refused() {
    let store = open("invalid-collections");
    let library = &store.library;
    let book = add(&store, "h1", "Dom Casmurro");
    let id = library.create_collection("One").unwrap();
    library.create_collection("Two").unwrap();
    assert_eq!(
        code(library.create_collection("One")),
        "collection_name_taken"
    );
    assert_eq!(
        code(library.rename_collection(&id, "Two")),
        "collection_name_taken"
    );
    assert_eq!(code(library.create_collection("  ")), "invalid_value");
    assert_eq!(code(library.rename_collection(&id, "")), "invalid_value");
    assert_eq!(code(library.rename_collection("x", "Three")), "not_found");
    assert_eq!(code(library.delete_collection("x")), "not_found");
    assert_eq!(code(library.add_to_collection("x", &book)), "not_found");
    assert_eq!(code(library.add_to_collection(&id, "x")), "not_found");
}

// --- Content ---

#[test]
fn text_and_contents_are_saved_read_and_replaced() {
    let store = open("content");
    let id = add(&store, "h1", "Dom Casmurro");
    let segments = [
        Segment {
            href: Some("ch1.xhtml".into()),
            text: "Uma noite destas".into(),
            needs_ocr: false,
        },
        Segment {
            href: None,
            text: String::new(),
            needs_ocr: true,
        },
    ];
    let toc = [
        TocEntry {
            depth: 0,
            title: "I".into(),
            segment: 0,
            fragment: None,
        },
        TocEntry {
            depth: 1,
            title: "II".into(),
            segment: 1,
            fragment: Some("part-2".into()),
        },
    ];
    let content = &store.content;
    assert_eq!(content.extractor_version(&id).unwrap(), None);
    content.save(&id, 1, &segments, &toc).unwrap();
    assert_eq!(content.extractor_version(&id).unwrap(), Some(1));
    assert_eq!(content.segments(&id).unwrap(), segments);
    assert_eq!(
        content.segment(&id, 0).unwrap().as_ref(),
        Some(&segments[0])
    );
    assert_eq!(content.segment(&id, 2).unwrap(), None);
    assert_eq!(content.toc(&id).unwrap(), toc);

    content.save(&id, 2, &segments[..1], &[]).unwrap();
    assert_eq!(content.extractor_version(&id).unwrap(), Some(2));
    assert_eq!(content.segments(&id).unwrap(), segments[..1]);
    assert!(content.toc(&id).unwrap().is_empty());

    content.delete(&id).unwrap();
    assert_eq!(content.extractor_version(&id).unwrap(), None);
    assert!(content.segments(&id).unwrap().is_empty());
}
