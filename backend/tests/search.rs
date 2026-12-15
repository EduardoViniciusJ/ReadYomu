use std::{
    fs,
    path::{Path, PathBuf},
};

use readyomu_domain::BookFormat;
use readyomu_lib::store::{Annotations, Database, NewBook, Segment, Store, new_id};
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

/// Empty data folder of one test, inside `target/`. Never the user's folder.
fn data_dir(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("search-{test}"));
    let _ = fs::remove_dir_all(&dir);
    dir
}

fn start(test: &str) -> App<MockRuntime> {
    let app = readyomu_lib::builder(mock_builder())
        .build(tauri::generate_context!())
        .expect("app builds");
    readyomu_lib::start(app.handle(), &data_dir(test)).expect("app starts");
    app
}

fn store(app: &App<MockRuntime>) -> &Store {
    app.state::<Database>()
        .inner()
        .store()
        .expect("databases open")
}

/// Adds a book with these segments straight to the databases.
fn add_book(app: &App<MockRuntime>, format: BookFormat, segments: &[String]) -> String {
    let id = new_id();
    let book = NewBook {
        id: id.clone(),
        file_hash: id.clone(),
        format,
        title: "Livro".into(),
        author: None,
        language: Some("pt".into()),
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    let store = store(app);
    store.library.add_book(&book).unwrap();
    let segments: Vec<Segment> = segments
        .iter()
        .map(|text| Segment {
            text: text.clone(),
            ..Segment::default()
        })
        .collect();
    store.content.save(&id, 1, &segments, &[]).unwrap();
    id
}

fn texts(texts: &[&str]) -> Vec<String> {
    texts.iter().map(|text| (*text).to_owned()).collect()
}

fn main_window(app: &App<MockRuntime>) -> WebviewWindow<MockRuntime> {
    app.get_webview_window("main").expect("main window is open")
}

fn invoke_from(
    url: &str,
    window: &WebviewWindow<MockRuntime>,
    body: Value,
) -> Result<Value, Value> {
    let request = InvokeRequest {
        cmd: "search_book".into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: url.parse().unwrap(),
        body: InvokeBody::Json(body),
        headers: Default::default(),
        invoke_key: tauri::test::INVOKE_KEY.to_string(),
    };
    get_ipc_response(window, request).map(|response| response.deserialize().unwrap())
}

fn search(
    app: &App<MockRuntime>,
    book_id: &str,
    query: &str,
    cursor: Value,
) -> Result<Value, Value> {
    let body = json!({ "bookId": book_id, "query": query, "cursor": cursor });
    invoke_from(LOCAL_URL, &main_window(app), body)
}

fn refused(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

fn assert_denied_by_acl(result: Result<Value, Value>) {
    let error = result.expect_err("must be denied").to_string();
    assert!(error.contains("not allowed"), "not an ACL denial: {error}");
}

#[test]
fn finds_the_query_with_and_without_accents() {
    let app = start("accents");
    let book = add_book(
        &app,
        BookFormat::Epub,
        &texts(&["Prefácio", "Meu coração e o CORACAO."]),
    );

    let page = search(&app, &book, "coração", Value::Null).unwrap();
    let expected = json!({
        "hits": [
            {
                "locator": { "segment": 1, "offset": 4 },
                "snippet": { "before": "Meu ", "match": "coração", "after": " e o CORACAO." }
            },
            {
                "locator": { "segment": 1, "offset": 16 },
                "snippet": { "before": "Meu coração e o ", "match": "CORACAO", "after": "." }
            }
        ],
        "nextCursor": null
    });
    assert_eq!(page, expected);
    assert_eq!(
        search(&app, &book, "\"coracao\"", Value::Null),
        Ok(expected)
    );
}

#[test]
fn pdf_hits_point_to_their_page() {
    let app = start("pdf");
    let book = add_book(
        &app,
        BookFormat::Pdf,
        &texts(&["capa", "", "a página três"]),
    );
    let page = search(&app, &book, "pagina", Value::Null).unwrap();
    assert_eq!(
        page["hits"][0]["locator"],
        json!({ "segment": 2, "offset": 0 })
    );
}

#[test]
fn large_book_is_paged_with_the_cursor() {
    let app = start("large");
    let pages: Vec<String> = (0..1000)
        .map(|n| format!("Página {n}: texto comum e um coração no fim."))
        .collect();
    let book = add_book(&app, BookFormat::Pdf, &pages);

    let mut seen = Vec::new();
    let mut cursor = Value::Null;
    loop {
        let page = search(&app, &book, "CORACAO", cursor).unwrap();
        let hits = page["hits"].as_array().unwrap();
        assert!(hits.len() <= 50);
        seen.extend(
            hits.iter()
                .map(|hit| hit["locator"]["segment"].as_u64().unwrap()),
        );
        cursor = page["nextCursor"].clone();
        if cursor.is_null() {
            break;
        }
    }
    assert_eq!(seen, (0..1000).collect::<Vec<u64>>());
}

#[test]
fn bad_queries_and_cursors_are_refused_with_a_code() {
    let app = start("refused");
    let book = add_book(&app, BookFormat::Txt, &texts(&["um coração"]));

    assert_eq!(
        search(&app, &book, "  ", Value::Null),
        refused("search_query_empty")
    );
    assert_eq!(
        search(&app, &book, "\"\"", Value::Null),
        refused("search_query_empty")
    );
    let long = "a".repeat(201);
    assert_eq!(
        search(&app, &book, &long, Value::Null),
        refused("search_query_too_long")
    );
    for cursor in ["", "abc", "0.x", "-1.0", "1.0", "0.999"] {
        assert_eq!(
            search(&app, &book, "coração", json!(cursor)),
            refused("invalid_cursor"),
            "cursor {cursor:?}"
        );
    }
}

#[test]
fn unknown_and_removed_books_are_not_found() {
    let app = start("not_found");
    let book = add_book(&app, BookFormat::Txt, &texts(&["um coração"]));
    assert_eq!(
        search(&app, &new_id(), "coração", Value::Null),
        refused("not_found")
    );
    let long_id = "x".repeat(10_000);
    assert_eq!(
        search(&app, &long_id, "coração", Value::Null),
        refused("not_found")
    );

    store(&app).remove_book(&book, Annotations::Keep).unwrap();
    assert_eq!(
        search(&app, &book, "coração", Value::Null),
        refused("not_found")
    );
}

#[test]
fn search_is_denied_to_other_windows_and_origins() {
    let app = start("denied");
    let book = add_book(&app, BookFormat::Txt, &texts(&["um coração"]));
    let body = json!({ "bookId": book, "query": "coração", "cursor": null });

    let other = WebviewWindowBuilder::new(&app, "other", WebviewUrl::default())
        .build()
        .expect("window opens");
    assert_denied_by_acl(invoke_from(LOCAL_URL, &other, body.clone()));
    let remote = "https://example.com";
    assert_denied_by_acl(invoke_from(remote, &main_window(&app), body));
}

/// Lines of a page in the measurement, with accents, like a real book.
const LINES: [&str; 5] = [
    "Uma noite destas, vindo da cidade para o Engenho Novo, encontrei",
    "no trem da Central um rapaz aqui do bairro, que eu conheço de vista",
    "e de chapéu. Cumprimentou-me, sentou-se ao pé de mim, falou da lua",
    "e dos ministros, e acabou recitando-me versos. A viagem era curta,",
    "e os versos pode ser que não fossem inteiramente maus; o coração.",
];

/// Times searches in a 1,000-page book through the real command. Not part of
/// the normal run:
/// cargo test --release -p readyomu --test search -- --ignored --nocapture
#[test]
#[ignore = "measurement, run by hand in release"]
fn measure_a_thousand_page_book() {
    let app = start("measure");
    let mut pages: Vec<String> = (0..1000)
        .map(|n| {
            (0..45)
                .map(|line| LINES[(n + line) % 5])
                .collect::<Vec<_>>()
                .join("\n")
        })
        .collect();
    pages[999].push_str(" Um ornitorrinco.");
    let chars: usize = pages.iter().map(|page| page.chars().count()).sum();
    let pdf = add_book(&app, BookFormat::Pdf, &pages);
    let txt = add_book(&app, BookFormat::Txt, &[pages.join("\n")]);
    println!("book: {} pages, {chars} chars", pages.len());
    for (name, book) in [("pdf", pdf), ("txt", txt)] {
        measure(&app, name, &book);
    }
}

fn measure(app: &App<MockRuntime>, name: &str, book: &str) {
    let time = |query: &str, cursor: Value| {
        let started = std::time::Instant::now();
        let page = search(app, book, query, cursor).unwrap();
        (started.elapsed(), page)
    };
    for query in ["ornitorrinco", "coracao", "inexistente", "pé de mim"] {
        let (elapsed, page) = time(query, Value::Null);
        let hits = page["hits"].as_array().unwrap().len();
        println!("{name}, first page of {query:?}: {hits} hits in {elapsed:?}");
    }
    let started = std::time::Instant::now();
    let (mut pages_read, mut hits, mut cursor) = (0, 0, Value::Null);
    loop {
        let (_, page) = time("coração", cursor);
        pages_read += 1;
        hits += page["hits"].as_array().unwrap().len();
        cursor = page["nextCursor"].clone();
        if cursor.is_null() {
            break;
        }
    }
    println!(
        "{name}, all {hits} hits of \"coração\" in {pages_read} pages: {:?}",
        started.elapsed()
    );
}
