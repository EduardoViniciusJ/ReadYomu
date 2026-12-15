//! Bookmarks, "I have read up to here" and web links, called the way the window calls them.

mod common;

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::{BookFormat, Location};
use readyomu_lib::store::{Database, NewBook, Segment, Store, new_id};
use serde_json::{Value, json};
use tauri::Manager;

fn store(app: &TestApp) -> &Store {
    app.0.state::<Database>().inner().store().unwrap()
}

fn add_book(app: &TestApp, format: BookFormat) -> String {
    let id = new_id();
    let book = NewBook {
        id: id.clone(),
        file_hash: id.clone(),
        format,
        title: "Livro".into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    store(app).library.add_book(&book).unwrap();
    let segment = Segment {
        href: None,
        text: "Texto.".into(),
        needs_ocr: false,
    };
    store(app).content.save(&id, 1, &[segment], &[]).unwrap();
    id
}

fn bookmark(segment: i64, offset: i64) -> Value {
    json!({
        "cfi": format!("epubcfi(/6/{segment}!/4/{offset})"),
        "segment": segment,
        "offset": offset,
        "quote": "Era uma vez",
        "label": "Capítulo 1",
    })
}

fn add(app: &TestApp, id: &str, bookmark: Value) -> Result<Value, Value> {
    app.invoke(
        "add_bookmark",
        json!({ "bookId": id, "bookmark": bookmark }),
    )
}

fn list(app: &TestApp, id: &str) -> Vec<Value> {
    let listed = app.invoke("list_bookmarks", json!({ "bookId": id }));
    listed.unwrap().as_array().unwrap().clone()
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

#[test]
fn bookmarks_are_added_listed_in_reading_order_and_deleted() {
    let app = TestApp::start(&data_dir("navigation-bookmarks"));
    let id = add_book(&app, BookFormat::Epub);
    let late = add(&app, &id, bookmark(9, 0)).unwrap();
    let early = add(&app, &id, bookmark(2, 50)).unwrap();
    assert_eq!(early["cfi"], "epubcfi(/6/2!/4/50)");
    assert_eq!(early["quote"], "Era uma vez");
    assert_eq!(early["label"], "Capítulo 1");
    assert_eq!(
        (&early["segment"], &early["offset"]),
        (&json!(2), &json!(50))
    );
    assert!(early["createdAt"].as_i64().unwrap() > 0);
    assert_eq!(list(&app, &id), [early, late.clone()]);

    let body = json!({ "bookId": id, "bookmarkId": late["id"] });
    assert_eq!(app.invoke("delete_bookmark", body.clone()), Ok(Value::Null));
    assert_eq!(list(&app, &id).len(), 1);
    assert_eq!(app.invoke("delete_bookmark", body), code("not_found"));
}

#[test]
fn a_bookmark_is_only_deleted_through_its_book() {
    let app = TestApp::start(&data_dir("navigation-other-book"));
    let (one, other) = (
        add_book(&app, BookFormat::Epub),
        add_book(&app, BookFormat::Txt),
    );
    let saved = add(&app, &one, bookmark(1, 1)).unwrap();
    let body = json!({ "bookId": other, "bookmarkId": saved["id"] });
    assert_eq!(app.invoke("delete_bookmark", body), code("not_found"));
    assert_eq!(list(&app, &one).len(), 1);
}

#[test]
fn bookmark_values_are_checked() {
    let app = TestApp::start(&data_dir("navigation-values"));
    let epub = add_book(&app, BookFormat::Epub);
    let pdf = add_book(&app, BookFormat::Pdf);
    let with = |field: &str, value: Value| {
        let mut changed = bookmark(1, 1);
        changed[field] = value;
        changed
    };
    for wrong in [
        with("segment", json!(-1)),
        with("offset", json!(-1)),
        with("offset", json!(1_i64 << 40)),
        with("quote", json!("é".repeat(201))),
        with("label", json!("é".repeat(201))),
        with("cfi", json!("x".repeat(5000))),
    ] {
        assert_eq!(add(&app, &epub, wrong), code("invalid_value"));
    }
    assert_eq!(
        add(&app, &pdf, with("offset", json!(1001))),
        code("invalid_value")
    );
    // At the limit, and without a chapter. A PDF has no CFI.
    add(&app, &epub, with("quote", json!("é".repeat(200)))).unwrap();
    let mut page = with("label", Value::Null);
    page["cfi"] = json!("");
    let saved = add(&app, &pdf, page).unwrap();
    assert_eq!((&saved["cfi"], &saved["label"]), (&json!(""), &Value::Null));

    assert_eq!(add(&app, "../x", bookmark(1, 1)), code("invalid_book_id"));
    assert_eq!(add(&app, &new_id(), bookmark(1, 1)), code("not_found"));
}

#[test]
fn the_user_can_move_the_spoiler_limit_to_where_the_reading_is() {
    let app = TestApp::start(&data_dir("navigation-read"));
    let id = add_book(&app, BookFormat::Epub);
    let mark = || app.invoke("mark_read_until_here", json!({ "bookId": id }));
    let jump = |segment: u32| {
        let place = json!({ "segment": segment, "offset": 7 });
        let position = json!({
            "cfi": "", "progress": 0.5, "segment": segment, "offset": 7,
            "visibleEnd": place, "arrivedBy": "jump",
        });
        let body = json!({ "bookId": id, "position": position });
        app.invoke("save_reading_position", body).unwrap();
    };
    let reached = || store(&app).library.position(&id).unwrap().unwrap().reached;
    let at = |segment| Location { segment, offset: 7 };

    assert_eq!(mark(), code("not_found"));
    jump(5);
    assert_eq!(reached(), Location::default());
    assert_eq!(mark(), Ok(Value::Null));
    assert_eq!(reached(), at(5));
    // Going back never hides what was already read.
    jump(2);
    mark().unwrap();
    assert_eq!(reached(), at(5));
}

/// Valid links are not opened here: that would start a real browser.
#[test]
fn only_plain_web_links_may_leave_the_app() {
    let app = TestApp::start(&data_dir("navigation-links"));
    let long = format!("https://example.com/{}", "a".repeat(2048));
    for url in [
        "",
        "example.com",
        "file:///C:/Windows/System32/calc.exe",
        "javascript:alert(1)",
        "data:text/html,x",
        "mailto:a@example.com",
        "ms-settings:",
        "https://user:pass@example.com/",
        "https://user@example.com/",
        "https://",
        long.as_str(),
    ] {
        let opened = app.invoke("open_external_link", json!({ "url": url }));
        assert_eq!(opened, code("invalid_link"), "{url}");
    }
}

#[test]
fn remote_pages_and_other_windows_are_denied() {
    let app = TestApp::start(&data_dir("navigation-acl"));
    let id = add_book(&app, BookFormat::Epub);
    let other = app.open("other");
    for (cmd, body) in [
        ("list_bookmarks", json!({ "bookId": id })),
        (
            "add_bookmark",
            json!({ "bookId": id, "bookmark": bookmark(1, 1) }),
        ),
        (
            "delete_bookmark",
            json!({ "bookId": id, "bookmarkId": "x" }),
        ),
        ("mark_read_until_here", json!({ "bookId": id })),
        ("open_external_link", json!({ "url": "" })),
        ("plugin:window|set_fullscreen", json!({ "value": true })),
    ] {
        let remote = app.invoke_from("https://example.com", &app.main(), cmd, body.clone());
        assert_denied_by_acl(remote);
        assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, cmd, body));
    }
}
