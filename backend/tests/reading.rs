//! Reading time: the commands, called the way the window calls them, and the table.

use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use readyomu_domain::{BookFormat, BookStatus, stats::DaySeconds};
use readyomu_lib::store::{Database, NewBook, Segment, Store, migrations, new_id};
use rusqlite::Connection;
use serde_json::{Value, json};
use tauri::{
    App, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{MockRuntime, get_ipc_response, mock_builder},
    webview::InvokeRequest,
};

const LOCAL_URL: &str = if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};
const PDF_PAGES: u32 = 100;

struct Setup {
    app: App<MockRuntime>,
    main: WebviewWindow<MockRuntime>,
    /// A time zone where it is about noon, so no test runs across midnight.
    offset: i64,
    today: i64,
}

/// Empty data folder of one test, inside `target/`. Never the user's folder.
fn data_dir(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("reading-{test}"));
    let _ = fs::remove_dir_all(&dir);
    dir
}

fn start(dir: &Path) -> Setup {
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    readyomu_lib::start(app.handle(), dir).expect("app starts");
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
    let minutes = (now.as_secs() / 60) as i64;
    let offset = 720 - minutes % 1_440;
    Setup {
        main: app.get_webview_window("main").expect("main window is open"),
        app,
        offset,
        today: (minutes + offset) / 1_440,
    }
}

fn call(
    url: &str,
    window: &WebviewWindow<MockRuntime>,
    cmd: &str,
    body: Value,
) -> Result<Value, Value> {
    let request = InvokeRequest {
        cmd: cmd.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: url.parse().unwrap(),
        body: InvokeBody::Json(body),
        headers: Default::default(),
        invoke_key: tauri::test::INVOKE_KEY.to_string(),
    };
    get_ipc_response(window, request).map(|body| body.deserialize().unwrap())
}

impl Setup {
    fn store(&self) -> &Store {
        self.app.state::<Database>().inner().store().unwrap()
    }

    fn call(&self, cmd: &str, body: Value) -> Result<Value, Value> {
        call(LOCAL_URL, &self.main, cmd, body)
    }

    fn add(&self, format: BookFormat, text: &str) -> String {
        let id = new_id();
        let book = NewBook {
            id: id.clone(),
            file_hash: format!("hash of {id}"),
            format,
            title: "Livro".into(),
            author: None,
            language: None,
            page_count: (format == BookFormat::Pdf).then_some(PDF_PAGES),
            has_cover: false,
            needs_ocr: false,
        };
        self.store().library.add_book(&book).unwrap();
        let segment = Segment {
            href: None,
            text: text.into(),
            needs_ocr: false,
        };
        self.store().content.save(&id, 1, &[segment], &[]).unwrap();
        id
    }

    fn record(&self, id: &str, seconds: i64) -> Result<Value, Value> {
        let offset = self.offset;
        let body = json!({ "bookId": id, "seconds": seconds, "utcOffsetMinutes": offset });
        self.call("record_reading", body)
    }

    /// Moves the saved position, as the reader does, and then sends the time.
    fn read_to(&self, id: &str, progress: f64, seconds: i64) {
        self.move_to(id, progress, "reading");
        self.record(id, seconds).unwrap();
    }

    fn move_to(&self, id: &str, progress: f64, arrived_by: &str) {
        let page = (progress * f64::from(PDF_PAGES)).round() as u32;
        let position = json!({
            "cfi": "", "progress": progress, "segment": page, "offset": 0,
            "visibleEnd": { "segment": page, "offset": 500 }, "arrivedBy": arrived_by,
        });
        let body = json!({ "bookId": id, "position": position });
        self.call("save_reading_position", body).unwrap();
    }

    fn read_on(&self, id: &str, days_ago: i64, seconds: u32) {
        let day = self.today - days_ago;
        let parts = [DaySeconds { day, seconds }];
        self.store().library.add_reading(id, &parts, 1.0).unwrap();
    }

    fn stats(&self) -> Value {
        let body = json!({ "utcOffsetMinutes": self.offset });
        self.call("get_reading_stats", body).unwrap()
    }
}

fn code<T>(code: &str) -> Result<T, Value> {
    Err(json!({ "code": code }))
}

fn close(value: &Value, expected: f64) -> bool {
    (value.as_f64().unwrap() - expected).abs() < 1e-6
}

#[test]
fn only_the_local_main_window_may_call_the_commands() {
    let setup = start(&data_dir("acl"));
    let id = setup.add(BookFormat::Txt, "Texto");
    let other = WebviewWindowBuilder::new(&setup.app, "other", WebviewUrl::default())
        .build()
        .expect("window opens");
    let commands = [
        (
            "record_reading",
            json!({ "bookId": id, "seconds": 30, "utcOffsetMinutes": 0 }),
        ),
        ("get_reading_stats", json!({ "utcOffsetMinutes": 0 })),
        ("set_daily_goal", json!({ "minutes": 15 })),
    ];
    for (cmd, body) in commands {
        for (url, window) in [(LOCAL_URL, &other), ("https://example.com", &setup.main)] {
            let error = call(url, window, cmd, body.clone()).expect_err("must be denied");
            assert!(error.to_string().contains("not allowed"), "{cmd}: {error}");
        }
        assert!(setup.call(cmd, body).is_ok(), "{cmd}");
    }
}

#[test]
fn nothing_read_yet() {
    let setup = start(&data_dir("empty"));
    let expected = json!({
        "today": setup.today, "currentStreak": 0, "longestStreak": 0,
        "weekPages": 0.0, "days": [], "books": [],
    });
    assert_eq!(setup.stats(), expected);
}

#[test]
fn reading_a_minute_today_marks_the_day() {
    let setup = start(&data_dir("today"));
    let id = setup.add(BookFormat::Txt, "Texto");
    let other = setup.add(BookFormat::Txt, "Outro");
    setup.record(&id, 30).unwrap();
    let stats = setup.stats();
    assert_eq!(stats["currentStreak"], 0, "less than a minute");
    let day = json!({ "day": setup.today, "seconds": 30, "pages": 0.0 });
    assert_eq!(stats["days"], json!([day]));

    setup.record(&other, 30).unwrap();
    let stats = setup.stats();
    assert_eq!(stats["days"][0]["seconds"], 60, "the books add up");
    assert_eq!(stats["currentStreak"], 1);
    assert_eq!(stats["longestStreak"], 1);
}

#[test]
fn a_suspended_computer_does_not_become_hours_of_reading() {
    let setup = start(&data_dir("suspended"));
    let id = setup.add(BookFormat::Txt, "Texto");
    setup.record(&id, 8 * 3_600).unwrap();
    assert_eq!(setup.stats()["days"][0]["seconds"], 60);
}

#[test]
fn invalid_calls_are_refused_and_count_nothing() {
    let setup = start(&data_dir("invalid"));
    let id = setup.add(BookFormat::Txt, "Texto");
    let removed = setup.add(BookFormat::Txt, "Removido");
    let body = json!({ "bookId": removed, "keepNotes": true });
    setup.call("remove_book", body).unwrap();

    assert_eq!(setup.record(&id, 0), code("invalid_value"));
    assert_eq!(setup.record(&id, -30), code("invalid_value"));
    assert_eq!(setup.record("../x", 30), code("invalid_book_id"));
    assert_eq!(setup.record(&new_id(), 30), code("not_found"));
    assert_eq!(setup.record(&removed, 30), code("not_found"));
    for offset in [-721, 841] {
        let body = json!({ "bookId": id, "seconds": 30, "utcOffsetMinutes": offset });
        assert_eq!(setup.call("record_reading", body), code("invalid_value"));
        let body = json!({ "utcOffsetMinutes": offset });
        assert_eq!(setup.call("get_reading_stats", body), code("invalid_value"));
    }
    assert_eq!(setup.stats()["days"], json!([]));
}

#[test]
fn pages_come_from_reading_forward() {
    let setup = start(&data_dir("pages"));
    let pdf = setup.add(BookFormat::Pdf, "Texto");
    let pages = || setup.stats()["days"][0]["pages"].clone();
    setup.read_to(&pdf, 0.40, 30);
    assert!(close(&pages(), 0.0), "the first send marks the start");
    setup.read_to(&pdf, 0.42, 30);
    assert!(close(&pages(), 2.0));
    setup.read_to(&pdf, 0.80, 30);
    assert!(close(&pages(), 2.0), "a jump");
    setup.read_to(&pdf, 0.81, 30);
    assert!(close(&pages(), 3.0), "goes on from the new place");
    setup.read_to(&pdf, 0.10, 30);
    assert!(close(&pages(), 3.0), "going back");
    setup.read_to(&pdf, 0.11, 30);
    assert!(close(&pages(), 4.0));
    assert!(close(&setup.stats()["weekPages"], 4.0));
}

#[test]
fn a_short_jump_is_not_reading() {
    let setup = start(&data_dir("short_jump"));
    let pdf = setup.add(BookFormat::Pdf, "Texto");
    let pages = || setup.stats()["days"][0]["pages"].clone();
    setup.read_to(&pdf, 0.40, 30);
    setup.move_to(&pdf, 0.43, "jump");
    setup.record(&pdf, 30).unwrap();
    assert!(close(&pages(), 0.0), "{}", pages());

    // One page before the jump and two after it, all in the same send.
    setup.move_to(&pdf, 0.44, "reading");
    setup.move_to(&pdf, 0.90, "jump");
    setup.read_to(&pdf, 0.92, 30);
    assert!(close(&pages(), 3.0), "{}", pages());

    setup.move_to(&pdf, 0.10, "jump");
    setup.read_to(&pdf, 0.11, 30);
    assert!(close(&pages(), 4.0), "a jump back: {}", pages());
}

#[test]
fn counting_pages_leaves_the_reading_limit_alone() {
    let setup = start(&data_dir("reading_limit"));
    let pdf = setup.add(BookFormat::Pdf, "Texto");
    let reached = || {
        let saved = setup.store().library.position(&pdf).unwrap();
        saved.unwrap().reached
    };
    setup.read_to(&pdf, 0.01, 30);
    setup.read_to(&pdf, 0.02, 30);
    let limit = reached();
    assert_eq!((limit.segment, limit.offset), (2, 500));
    setup.move_to(&pdf, 0.60, "jump");
    setup.record(&pdf, 30).unwrap();
    assert_eq!(reached(), limit);
}

#[test]
fn a_book_without_pages_uses_its_text() {
    let setup = start(&data_dir("standard_page"));
    // 20 pages of 1,500 characters; accents count as one.
    let id = setup.add(BookFormat::Txt, &"é".repeat(30_000));
    setup.read_to(&id, 0.0, 30);
    setup.read_to(&id, 0.1, 30);
    assert!(close(&setup.stats()["days"][0]["pages"], 2.0));
}

#[test]
fn the_time_left_needs_ten_minutes_in_the_book() {
    let setup = start(&data_dir("time_left"));
    let id = setup.add(BookFormat::Pdf, "Texto");
    for step in 0..9 {
        setup.read_to(&id, 0.40 + f64::from(step) / 100.0, 60);
    }
    assert_eq!(setup.stats()["books"], json!([]));
    setup.read_to(&id, 0.50, 60);
    // A tenth of the book in 10 minutes; half of it is left.
    let expected = json!([{ "bookId": id, "secondsLeft": 3_000 }]);
    assert_eq!(setup.stats()["books"], expected);
}

#[test]
fn deleting_a_book_keeps_the_days() {
    let setup = start(&data_dir("delete"));
    let id = setup.add(BookFormat::Txt, "Texto");
    setup.read_on(&id, 1, 600);
    setup.read_on(&id, 0, 600);
    let before = setup.stats();
    assert_eq!(before["currentStreak"], 2);
    let body = json!({ "bookId": id, "keepNotes": false });
    setup.call("remove_book", body).unwrap();
    assert_eq!(setup.stats(), before);
}

#[test]
fn the_board_has_53_weeks_and_the_record_the_whole_history() {
    let setup = start(&data_dir("board"));
    let id = setup.add(BookFormat::Txt, "Texto");
    for days_ago in [500, 499, 498, 370, 6, 7] {
        setup.read_on(&id, days_ago, 60);
    }
    let stats = setup.stats();
    let days: Vec<i64> = stats["days"]
        .as_array()
        .unwrap()
        .iter()
        .map(|day| setup.today - day["day"].as_i64().unwrap())
        .collect();
    assert_eq!(days, [370, 7, 6]);
    assert_eq!(stats["longestStreak"], 3);
    assert_eq!(stats["currentStreak"], 0);
}

#[test]
fn the_goal_is_off_until_the_user_sets_it() {
    let dir = data_dir("goal");
    let setup = start(&dir);
    let goal = |minutes: Value| setup.call("set_daily_goal", json!({ "minutes": minutes }));
    let state = setup.call("get_state", json!({})).unwrap();
    assert_eq!(state["dailyGoalMinutes"], Value::Null);
    assert_eq!(goal(json!(25)).unwrap()["dailyGoalMinutes"], 25);
    for invalid in [0, -1, 1_441] {
        assert_eq!(goal(json!(invalid)), code("invalid_daily_goal"));
    }
    let restarted = start(&dir).call("get_state", json!({})).unwrap();
    assert_eq!(restarted["dailyGoalMinutes"], 25);
    assert_eq!(goal(Value::Null).unwrap()["dailyGoalMinutes"], Value::Null);
}

#[test]
fn a_goal_edited_by_hand_out_of_the_limits_is_off() {
    let dir = data_dir("goal_by_hand");
    fs::create_dir_all(&dir).unwrap();
    let text = r#"{ "ui_theme": "light", "daily_goal_minutes": 9999 }"#;
    fs::write(dir.join("preferences.json"), text).unwrap();
    let state = start(&dir).call("get_state", json!({})).unwrap();
    assert_eq!(state["dailyGoalMinutes"], Value::Null);
    assert_eq!(state["uiTheme"], "light");
}

/// `readyomu.db` as an older version left it, with a book and its position.
fn old_library(test: &str, versions: &[&str], more: &str) -> PathBuf {
    let dir = data_dir(test);
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("readyomu.db");
    let old = migrations::open(&path, &dir.join("backups"), versions).unwrap();
    old.execute_batch(
        "INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at)
            VALUES ('book', 'hash', 'txt', 'Antigo', 'antigo', 1, 1);
         INSERT INTO positions (book_id, segment, offset, progress, created_at, updated_at)
            VALUES ('book', 0, 0, 0.5, 1, 1);",
    )
    .unwrap();
    old.execute_batch(more).unwrap();
    dir
}

/// Opens the library with this version of the app: the old data is there and the
/// reading time works.
fn updated(dir: &Path) -> Store {
    let store = Store::open(dir).unwrap();
    let conn = Connection::open(dir.join("readyomu.db")).unwrap();
    let version = conn.query_row("PRAGMA user_version", [], |row| row.get::<_, u32>(0));
    assert_eq!(version.unwrap(), 17);
    let book = store.library.book("book").unwrap();
    assert_eq!((book.title.as_str(), book.progress), ("Antigo", 0.5));
    assert_eq!(book.status, BookStatus::Unread);
    let parts = [DaySeconds { day: 9, seconds: 5 }];
    store.library.add_reading("book", &parts, 10.0).unwrap();
    let days = store.library.reading_days().unwrap();
    assert_eq!(days.len(), 1);
    assert_eq!((days[0].day, days[0].seconds, days[0].pages), (9, 5, 0.0));
    store
}

const V1: &str = include_str!("../src/store/library_v1.sql");
const V2: &str = include_str!("../src/store/library_v2.sql");

#[test]
fn a_version_1_library_goes_to_version_3_with_its_data() {
    let dir = old_library("version_1", &[V1], "");
    updated(&dir);
    assert!(dir.join("backups/readyomu-v1.db").exists());
}

#[test]
fn a_version_2_library_goes_to_version_3_with_its_highlights_and_notes() {
    let dir = old_library(
        "version_2",
        &[V1, V2],
        "INSERT INTO highlights (id, book_id, segment, offset, anchor, quote, color, note,
            created_at, updated_at)
            VALUES ('mark', 'book', 0, 3, '{}', 'It was', 'yellow', 'Start', 1, 1);
         INSERT INTO notes (id, book_id, body, created_at, updated_at)
            VALUES ('note', 'book', 'Read again', 1, 1);",
    );
    updated(&dir);
    assert!(dir.join("backups/readyomu-v2.db").exists());
    let conn = Connection::open(dir.join("readyomu.db")).unwrap();
    let text = |sql: &str| conn.query_row(sql, [], |row| row.get::<_, String>(0));
    let highlight = text("SELECT quote || '|' || color || '|' || note FROM highlights");
    assert_eq!(highlight.unwrap(), "It was|yellow|Start");
    assert_eq!(text("SELECT body FROM notes").unwrap(), "Read again");
    // Everything written before the AI could write is the user's.
    for table in ["highlights", "notes"] {
        let source = text(&format!("SELECT source FROM {table}"));
        assert_eq!(source.unwrap(), "user", "{table}");
    }
}
