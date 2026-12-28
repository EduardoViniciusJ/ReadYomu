//! `highlight_passage` (T67): the AI quotes a passage of the open book, the app finds it
//! in the text, the window says where it is on the page, and the app checks that and
//! saves the highlight. Here a thread answers in the place of the window.

mod common;

use std::{
    sync::mpsc::{Receiver, Sender, channel},
    thread,
    time::{Duration, Instant},
};

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, bridge, data_dir, invoke_on};
use readyomu_domain::BookFormat;
use readyomu_lib::store::{Database, NewBook, Segment, TocEntry, new_id};
use readyomu_protocol::Connection;
use serde_json::{Value, json};
use tauri::{Listener, Manager, WebviewWindow, test::MockRuntime};

const CFI: &str = "epubcfi(/6/4!/4/2,/1:0,/1:9)";
const ONE: &str = "Chapter One\n\nIt was a cold night.  Capitu came in.\n\nThe end.";
const TWO: &str = "Chapter Two\n\nThe first paragraph\nof two. It ends here.\n\nCapitu came in.";
const THREE: &str = "Chapter Three\n\nCapitu laughed.\n\n";
const FORMATS: [BookFormat; 3] = [BookFormat::Epub, BookFormat::Txt, BookFormat::Pdf];
/// Longer than the app waits for the window, shorter than the sidecar waits for the app.
const WAIT: Duration = Duration::from_secs(14);

struct Setup {
    app: TestApp,
    connection: Connection,
    changes: Receiver<Value>,
    asked: Receiver<Value>,
}

fn setup(test: &str) -> Setup {
    let dir = data_dir(&format!("mcp-passage-{test}"));
    let app = TestApp::start(&dir);
    let connection = bridge::connection(&dir);
    let changes = events(&app, "annotations-changed");
    let asked = events(&app, "passage-wanted");
    Setup {
        app,
        connection,
        changes,
        asked,
    }
}

fn events(app: &TestApp, name: &str) -> Receiver<Value> {
    let (sender, receiver): (Sender<Value>, _) = channel();
    app.main().listen(name, move |event| {
        let _ = sender.send(serde_json::from_str(event.payload()).unwrap());
    });
    receiver
}

impl Setup {
    /// Adds a book with these segments, a chapter at the start of each, and opens it.
    fn book_of(&self, format: BookFormat, texts: &[&str]) -> String {
        let id = new_id();
        let book = NewBook {
            id: id.clone(),
            file_hash: format!("hash {id}"),
            format,
            title: "Dom Casmurro".into(),
            author: None,
            language: None,
            page_count: (format == BookFormat::Pdf).then_some(texts.len() as u32),
            has_cover: false,
            needs_ocr: false,
        };
        let segments: Vec<_> = texts
            .iter()
            .map(|text| Segment {
                text: (*text).into(),
                ..Segment::default()
            })
            .collect();
        let toc: Vec<_> = (0..texts.len() as u32)
            .map(|segment| TocEntry {
                depth: 0,
                title: format!("Chapter {}", segment + 1),
                segment,
                fragment: None,
            })
            .collect();
        let database = self.app.0.state::<Database>();
        let store = database.store().unwrap();
        store.library.add_book(&book).unwrap();
        store.content.save(&id, 1, &segments, &toc).unwrap();
        self.open(&id);
        id
    }

    /// The three chapters; a TXT is one segment.
    fn book(&self, format: BookFormat) -> String {
        match format {
            BookFormat::Txt => self.book_of(format, &[&[ONE, TWO, THREE].join("\n")]),
            _ => self.book_of(format, &[ONE, TWO, THREE]),
        }
    }

    fn open(&self, id: &str) {
        let body = json!({ "bookId": id });
        self.app.invoke("open_book", body).unwrap();
    }

    fn close(&self, id: &str) {
        let body = json!({ "bookId": id });
        self.app.invoke("close_book", body).unwrap();
    }

    fn highlights(&self, id: &str) -> Vec<Value> {
        let body = json!({ "bookId": id });
        let listed = self.app.invoke("list_highlights", body).unwrap();
        listed.as_array().unwrap().clone()
    }

    /// The call, with a window that does not take part.
    fn call(&self, id: &str, args: Value) -> Result<Value, String> {
        call(&self.connection, id, args)
    }

    /// The call, with a window that answers with what `place` gives. The second value is
    /// what the window was asked.
    fn call_placed(
        &self,
        id: &str,
        args: Value,
        place: impl FnOnce(&Value) -> Value,
    ) -> (Result<Value, String>, Value) {
        self.call_while(id, args, |asked, window| {
            let _ = reply(window, &asked["requestId"], place(asked));
        })
    }

    /// The call, doing `meanwhile` when the window is asked.
    fn call_while(
        &self,
        id: &str,
        args: Value,
        meanwhile: impl FnOnce(&Value, &WebviewWindow<MockRuntime>),
    ) -> (Result<Value, String>, Value) {
        let (connection, book) = (self.connection.clone(), id.to_owned());
        let calling = thread::spawn(move || call(&connection, &book, args));
        let start = Instant::now();
        // An answer without asking the window ends the wait too.
        let asked = loop {
            let asked = self.asked.recv_timeout(Duration::from_millis(50));
            if asked.is_ok() || calling.is_finished() || start.elapsed() > WAIT {
                break asked.unwrap_or(Value::Null);
            }
        };
        if !asked.is_null() {
            meanwhile(&asked, &self.app.main());
        }
        (calling.join().expect("the call ends"), asked)
    }

    /// The highlight the call made, with a window that finds it.
    fn made(&self, format: BookFormat, id: &str, args: Value) -> Value {
        let (answer, _) = self.call_placed(id, args.clone(), |asked| place(format, asked));
        let answer = answer.unwrap_or_else(|code| panic!("{format:?} {args}: {code}"));
        assert_eq!(answer["created"], true, "{format:?}: {answer}");
        let all = self.highlights(id);
        let made = all.iter().find(|highlight| highlight["id"] == answer["id"]);
        made.expect("the new highlight is listed").clone()
    }

    /// Nothing was saved, the window was not told of a change nor asked anything.
    fn assert_untouched(&self, id: &str) {
        assert!(self.highlights(id).is_empty());
        let moment = Duration::from_millis(100);
        assert!(self.changes.recv_timeout(moment).is_err(), "told");
        assert!(self.asked.try_recv().is_err(), "asked");
    }
}

/// With every argument, as the sidecar sends them.
fn call(connection: &Connection, id: &str, args: Value) -> Result<Value, String> {
    let mut all = json!({
        "book_id": id, "text": null, "until": null, "chapter": null, "page": null,
        "occurrence": null, "color": null, "note": null,
    });
    for (name, value) in args.as_object().unwrap() {
        all[name] = value.clone();
    }
    bridge::call(connection, "highlight_passage", all)
}

fn reply(
    window: &WebviewWindow<MockRuntime>,
    request: &Value,
    place: Value,
) -> Result<Value, Value> {
    let body = json!({ "requestId": request, "place": place });
    invoke_on(LOCAL_URL, window, "place_passage", body)
}

/// Where the window finds what it was asked, in each format.
fn place(format: BookFormat, asked: &Value) -> Value {
    let parts = asked["parts"].as_array().unwrap();
    let texts: Vec<&str> = parts.iter().map(|p| p["text"].as_str().unwrap()).collect();
    let (first, last) = (&parts[0], &parts[parts.len() - 1]);
    let (offset, anchor) = match format {
        BookFormat::Epub => (first["start"].clone(), json!({ "cfi": CFI })),
        BookFormat::Txt => {
            let (start, end) = (&first["start"], &last["end"]);
            let anchor = json!({ "cfi": CFI, "start": start, "end": end });
            (start.clone(), anchor)
        }
        BookFormat::Pdf => {
            let rects = json!([{ "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.02 }]);
            let parts: Vec<_> = parts
                .iter()
                .map(|part| {
                    json!({ "page": part["segment"], "start": part["start"],
                        "end": part["end"], "rects": rects })
                })
                .collect();
            (json!(200), json!({ "parts": parts }))
        }
    };
    json!({
        "segment": first["segment"], "offset": offset, "anchor": anchor,
        "quote": texts.join(" "), "prefix": asked["prefix"], "suffix": asked["suffix"],
    })
}

fn refused(code: &str) -> Result<Value, String> {
    Err(code.into())
}

fn words(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

// --- The passage ---

#[test]
fn the_ai_highlights_a_text_it_quotes_in_every_format() {
    let setup = setup("quote");
    for format in FORMATS {
        let id = setup.book(format);
        let args = json!({ "text": "capitu  LAUGHED", "color": "green", "note": "X" });
        let (answer, asked) = setup.call_placed(&id, args, |asked| place(format, asked));
        let answer = answer.unwrap_or_else(|code| panic!("{format:?}: {code}"));
        let highlight = &setup.highlights(&id)[0];
        assert_eq!(
            (&answer["bookId"], &answer["id"], &answer["created"]),
            (&json!(id), &highlight["id"], &json!(true)),
            "{format:?}"
        );
        assert_eq!(answer["color"], "green");
        assert_eq!(answer["bookContent"]["quote"], "Capitu laughed");
        assert_eq!(answer["bookContent"]["note"], "X");
        assert!(answer["bookContent"]["notice"].is_string());
        // The text is the one of the book, not what the AI typed.
        assert_eq!(highlight["quote"], "Capitu laughed");
        assert_eq!(
            (
                &highlight["color"],
                &highlight["note"],
                &highlight["source"]
            ),
            (&json!("green"), &json!("X"), &json!("ai")),
            "{format:?}"
        );
        assert_eq!(asked["bookId"], json!(id));
        let changed = setup.changes.recv_timeout(Duration::from_secs(1));
        assert_eq!(changed.unwrap()["bookId"], json!(id));
        assert!(setup.changes.try_recv().is_err(), "told once");
    }
}

#[test]
fn the_window_is_asked_for_the_exact_place() {
    let setup = setup("asked");
    let id = setup.book(BookFormat::Epub);
    let args = json!({ "text": "Capitu laughed" });
    let (_, asked) = setup.call_placed(&id, args, |_| Value::Null);
    let part = json!({ "segment": 2, "start": 15, "end": 29, "text": "Capitu laughed" });
    assert_eq!(asked["parts"], json!([part]), "{asked}");
    assert_eq!(asked["prefix"], "Chapter Three\n\n");
    assert_eq!(asked["suffix"], ".\n\n");
    assert!(asked["requestId"].is_string());
}

#[test]
fn without_a_color_it_is_yellow_and_without_a_note_it_has_none() {
    let setup = setup("defaults");
    let id = setup.book(BookFormat::Epub);
    let made = setup.made(BookFormat::Epub, &id, json!({ "text": "a cold night" }));
    assert_eq!(made["color"], "yellow");
    assert_eq!(made["note"], Value::Null);
}

#[test]
fn a_long_passage_is_told_by_its_first_and_last_words() {
    let setup = setup("until");
    for format in FORMATS {
        let id = setup.book(format);
        // What "the first paragraph of chapter 2" comes to. A TXT has no chapters.
        let chapter = (format != BookFormat::Txt).then_some(2);
        let args = json!({
            "text": "The first paragraph", "until": "ends here.", "chapter": chapter,
            "color": "green", "note": "X",
        });
        let made = setup.made(format, &id, args);
        let quote = words(made["quote"].as_str().unwrap());
        assert_eq!(
            quote, "The first paragraph of two. It ends here.",
            "{format:?}"
        );
    }
}

#[test]
fn a_chapter_alone_is_highlighted_whole() {
    let setup = setup("chapter");
    for format in [BookFormat::Epub, BookFormat::Pdf] {
        let id = setup.book(format);
        let made = setup.made(format, &id, json!({ "chapter": 3 }));
        assert_eq!(made["segment"], 2, "{format:?}");
        let quote = words(made["quote"].as_str().unwrap());
        assert_eq!(quote, "Chapter Three Capitu laughed.");
    }
}

#[test]
fn a_page_of_a_pdf_is_highlighted_whole_or_limits_the_search() {
    let setup = setup("page");
    let id = setup.book(BookFormat::Pdf);
    let whole = setup.made(BookFormat::Pdf, &id, json!({ "page": 3 }));
    let quote = words(whole["quote"].as_str().unwrap());
    assert_eq!(quote, "Chapter Three Capitu laughed.");
    let args = json!({ "page": 2, "text": "Capitu came in" });
    assert_eq!(setup.made(BookFormat::Pdf, &id, args)["segment"], 1);
}

#[test]
fn a_passage_of_a_pdf_may_go_through_pages() {
    let setup = setup("pages");
    let id = setup.book(BookFormat::Pdf);
    let args = json!({ "text": "The end.", "until": "of two." });
    let made = setup.made(BookFormat::Pdf, &id, args);
    let parts = made["anchor"]["parts"].as_array().unwrap();
    let pages: Vec<_> = parts.iter().map(|part| part["page"].clone()).collect();
    assert_eq!(pages, [0, 1]);
}

// --- More than one place ---

#[test]
fn a_repeated_text_gives_the_places_to_choose_from() {
    let setup = setup("repeated");
    for format in FORMATS {
        let id = setup.book(format);
        let answer = setup.call(&id, json!({ "text": "Capitu came in" }));
        let answer = answer.unwrap_or_else(|code| panic!("{format:?}: {code}"));
        assert_eq!(
            (&answer["created"], &answer["reason"], &answer["total"]),
            (&json!(false), &json!("repeated"), &json!(2)),
            "{answer}"
        );
        let places = answer["bookContent"]["places"].as_array().unwrap();
        assert_eq!(places.len(), 2);
        assert_eq!(
            (&places[0]["occurrence"], &places[1]["occurrence"]),
            (&json!(1), &json!(2))
        );
        let before = places[0]["before"].as_str().unwrap();
        assert!(before.ends_with("cold night. "), "{before:?}");
        let page = (format == BookFormat::Pdf).then_some(2);
        assert_eq!(places[1]["page"], json!(page), "{format:?}");
        if format != BookFormat::Txt {
            assert_eq!(places[1]["chapter"]["number"], 2);
        }
        setup.assert_untouched(&id);

        let args = json!({ "text": "Capitu came in", "occurrence": 2 });
        let made = setup.made(format, &id, args);
        let expected = if format == BookFormat::Txt { 0 } else { 1 };
        assert_eq!(made["segment"], expected, "{format:?}");
        assert!(made["prefix"].as_str().unwrap().contains("ends here"));
        while setup.changes.try_recv().is_ok() {}
    }
}

#[test]
fn a_chapter_limits_where_the_text_is_looked_for() {
    let setup = setup("in-chapter");
    let id = setup.book(BookFormat::Epub);
    let args = json!({ "text": "Capitu came in", "chapter": 2 });
    assert_eq!(setup.made(BookFormat::Epub, &id, args)["segment"], 1);
    let args = json!({ "text": "Capitu came in", "chapter": 3 });
    assert_eq!(setup.call(&id, args), refused("passage_not_found"));
}

#[test]
fn only_the_first_places_of_a_very_repeated_text_are_listed() {
    let setup = setup("many");
    let id = setup.book_of(BookFormat::Epub, &["again and ".repeat(500).as_str()]);
    let answer = setup.call(&id, json!({ "text": "again" })).unwrap();
    assert_eq!(answer["total"], 500);
    assert_eq!(
        answer["bookContent"]["places"].as_array().unwrap().len(),
        10
    );
}

#[test]
fn an_occurrence_that_is_not_there_is_refused() {
    let setup = setup("occurrence");
    let id = setup.book(BookFormat::Epub);
    for occurrence in [0, 3, u32::MAX] {
        let args = json!({ "text": "Capitu came in", "occurrence": occurrence });
        assert_eq!(setup.call(&id, args), refused("occurrence_not_found"));
    }
    setup.assert_untouched(&id);
}

// --- Refused before asking the window ---

#[test]
fn a_text_that_is_not_in_the_book_is_not_highlighted() {
    let setup = setup("not-found");
    for format in FORMATS {
        let id = setup.book(format);
        for args in [
            json!({ "text": "Bentinho laughed" }),
            json!({ "text": "Capitu laughed", "until": "Bentinho" }),
        ] {
            let answer = setup.call(&id, args.clone());
            assert_eq!(answer, refused("passage_not_found"), "{format:?} {args}");
        }
        setup.assert_untouched(&id);
    }
}

#[test]
fn bad_arguments_are_refused() {
    let setup = setup("arguments");
    let id = setup.book(BookFormat::Epub);
    let text = "Capitu laughed";
    let long = "a".repeat(2_001);
    for (args, code) in [
        (json!({}), "nothing_to_highlight"),
        (json!({ "text": " \n" }), "nothing_to_highlight"),
        (json!({ "until": text }), "nothing_to_highlight"),
        (json!({ "text": long }), "passage_too_long"),
        (json!({ "text": text, "color": "red" }), "invalid_color"),
        (json!({ "text": text, "note": " " }), "note_empty"),
        (
            json!({ "text": text, "note": "x".repeat(10_001) }),
            "note_too_long",
        ),
        (json!({ "chapter": 0 }), "chapter_not_found"),
        (json!({ "chapter": 4 }), "chapter_not_found"),
        // The pages of an EPUB are only estimated.
        (json!({ "page": 1 }), "page_not_found"),
    ] {
        assert_eq!(setup.call(&id, args.clone()), refused(code), "{args}");
    }
    setup.assert_untouched(&id);
    let id = setup.book(BookFormat::Pdf);
    for page in [0, 4, u32::MAX] {
        let answer = setup.call(&id, json!({ "page": page }));
        assert_eq!(answer, refused("page_not_found"), "{page}");
    }
    setup.assert_untouched(&id);
}

#[test]
fn a_chapter_or_a_page_without_text_is_not_highlighted() {
    let setup = setup("no-text");
    let id = setup.book_of(BookFormat::Pdf, &["Text.", " \n"]);
    for args in [json!({ "page": 2 }), json!({ "chapter": 2 })] {
        assert_eq!(setup.call(&id, args), refused("passage_not_found"));
    }
    setup.assert_untouched(&id);
}

#[test]
fn a_passage_over_the_limit_of_a_highlight_is_refused() {
    let setup = setup("too-long");
    let long = format!("Begin {} finish.", "word ".repeat(4_000));
    let id = setup.book_of(BookFormat::Epub, &[&long]);
    for args in [
        json!({ "chapter": 1 }),
        json!({ "text": "Begin", "until": "finish." }),
    ] {
        assert_eq!(setup.call(&id, args), refused("passage_too_long"));
    }
    setup.assert_untouched(&id);
    // A PDF has a limit of pages too.
    let pages = ["Some words."; 21];
    let id = setup.book_of(BookFormat::Pdf, &pages);
    let args = json!({ "text": "Some", "until": "words.", "occurrence": 1 });
    setup.made(BookFormat::Pdf, &id, args);
    let mut pages = pages.to_vec();
    (pages[0], pages[20]) = ("Begin.", "Finish.");
    let id = setup.book_of(BookFormat::Pdf, &pages);
    let args = json!({ "text": "Begin.", "until": "Finish." });
    assert_eq!(setup.call(&id, args), refused("passage_too_long"));
}

#[test]
fn a_passage_through_two_files_of_an_epub_is_refused() {
    let setup = setup("crosses");
    let id = setup.book(BookFormat::Epub);
    let args = json!({ "text": "The end.", "until": "of two." });
    assert_eq!(setup.call(&id, args), refused("passage_crosses_parts"));
    setup.assert_untouched(&id);
}

#[test]
fn only_the_open_book_is_written() {
    let setup = setup("other-book");
    let args = json!({ "text": "Capitu laughed" });
    assert_eq!(setup.call("b", args.clone()), refused("no_book_open"));
    let old = setup.book(BookFormat::Epub);
    let open = setup.book(BookFormat::Epub);
    assert_eq!(setup.call(&old, args), refused("another_book_open"));
    setup.assert_untouched(&old);
    setup.assert_untouched(&open);
}

// --- What the window answers is checked ---

#[test]
fn a_place_that_is_not_the_one_asked_for_is_refused() {
    let setup = setup("wrong-place");
    for format in FORMATS {
        let id = setup.book(format);
        let changes: [(&str, Value); 6] = [
            ("quote", json!("Capitu left")),
            ("quote", json!("Capitu")),
            ("quote", json!("")),
            ("segment", json!(1)),
            ("anchor", json!({ "cfi": "javascript:alert(1)" })),
            ("prefix", json!("x".repeat(33))),
        ];
        for (field, value) in changes {
            let args = json!({ "text": "Capitu laughed" });
            let (answer, asked) = setup.call_placed(&id, args, |asked| {
                let mut wrong = place(format, asked);
                wrong[field] = value.clone();
                wrong
            });
            assert!(!asked.is_null(), "{format:?}: the window was not asked");
            let what = format!("{format:?} {field} {value}");
            assert_eq!(answer, refused("passage_not_placed"), "{what}");
        }
        setup.assert_untouched(&id);
    }
}

#[test]
fn an_offset_that_is_not_the_one_asked_for_is_refused() {
    let setup = setup("wrong-offset");
    // The offset of a PDF is a height, which only the window knows.
    for format in [BookFormat::Epub, BookFormat::Txt] {
        let id = setup.book(format);
        let args = json!({ "text": "Capitu laughed" });
        let (answer, _) = setup.call_placed(&id, args, |asked| {
            let mut wrong = place(format, asked);
            wrong["offset"] = json!(0);
            wrong
        });
        assert_eq!(answer, refused("passage_not_placed"), "{format:?}");
        setup.assert_untouched(&id);
    }
}

#[test]
fn a_window_that_does_not_find_the_passage_says_so() {
    let setup = setup("null");
    let id = setup.book(BookFormat::Epub);
    for answered in [Value::Null, json!("x"), json!({})] {
        let args = json!({ "text": "Capitu laughed" });
        let (answer, _) = setup.call_placed(&id, args, |_| answered.clone());
        assert_eq!(answer, refused("passage_not_placed"), "{answered}");
    }
    setup.assert_untouched(&id);
}

#[test]
fn hyphens_and_ligatures_may_differ_only_in_a_pdf() {
    let setup = setup("letters");
    let other = "Capi-tu came in from the o\u{FB03}ce";
    for (format, created) in [(BookFormat::Pdf, true), (BookFormat::Epub, false)] {
        let id = setup.book_of(format, &["Capitu came in from the office."]);
        let args = json!({ "text": "Capitu came in from the office" });
        let (answer, _) = setup.call_placed(&id, args, |asked| {
            let mut read = place(format, asked);
            read["quote"] = json!(other);
            read
        });
        match created {
            true => assert_eq!(answer.unwrap()["created"], true),
            false => assert_eq!(answer, refused("passage_not_placed")),
        }
    }
}

// --- While the app waits ---

#[test]
fn a_book_changed_or_closed_while_waiting_is_not_written() {
    let setup = setup("changed");
    let other = setup.book(BookFormat::Epub);
    let id = setup.book(BookFormat::Epub);
    for (code, next) in [("another_book_open", Some(&other)), ("no_book_open", None)] {
        setup.open(&id);
        let args = json!({ "text": "Capitu laughed" });
        let (answer, _) = setup.call_while(&id, args, |asked, window| {
            match next {
                Some(next) => setup.open(next),
                None => setup.close(&id),
            }
            let _ = reply(window, &asked["requestId"], place(BookFormat::Epub, asked));
        });
        assert_eq!(answer, refused(code));
    }
    setup.assert_untouched(&id);
    setup.assert_untouched(&other);
}

#[test]
fn a_window_that_does_not_answer_ends_the_call_and_answers_too_late() {
    let setup = setup("late");
    let id = setup.book(BookFormat::Epub);
    let start = Instant::now();
    let (answer, asked) = setup.call_while(&id, json!({ "text": "Capitu laughed" }), |_, _| {});
    assert_eq!(answer, refused("reader_not_responding"));
    // The sidecar gives up at 15 s: it must hear this first.
    assert!(start.elapsed() < WAIT, "{:?}", start.elapsed());
    let late = reply(
        &setup.app.main(),
        &asked["requestId"],
        place(BookFormat::Epub, &asked),
    );
    assert_eq!(late.unwrap_err()["code"], "passage_not_wanted");
    setup.assert_untouched(&id);
}

#[test]
fn only_the_first_answer_to_a_request_counts() {
    let setup = setup("twice");
    let id = setup.book(BookFormat::Epub);
    let args = json!({ "text": "Capitu laughed" });
    let (answer, asked) = setup.call_while(&id, args, |asked, window| {
        let place = place(BookFormat::Epub, asked);
        reply(window, &asked["requestId"], place.clone()).expect("the first is taken");
        let again = reply(window, &asked["requestId"], place).unwrap_err();
        assert_eq!(again["code"], "passage_not_wanted");
    });
    assert!(!asked.is_null(), "the window was not asked: {answer:?}");
    assert_eq!(setup.highlights(&id).len(), 1);
    for unknown in ["", "1", &"9".repeat(5_000)] {
        let answer = reply(&setup.app.main(), &json!(unknown), Value::Null);
        assert_eq!(answer.unwrap_err()["code"], "passage_not_wanted");
    }
}

#[test]
fn two_calls_at_once_get_each_its_own_place() {
    let setup = setup("together");
    let id = setup.book(BookFormat::Epub);
    let calls = ["a cold night", "Capitu laughed"].map(|text| {
        let (connection, id) = (setup.connection.clone(), id.clone());
        thread::spawn(move || call(&connection, &id, json!({ "text": text })))
    });
    let asked: Vec<Value> = (0..2)
        .filter_map(|_| setup.asked.recv_timeout(Duration::from_secs(5)).ok())
        .collect();
    assert_eq!(asked.len(), 2, "the window is asked for both");
    // The last one asked is answered first.
    for asked in asked.iter().rev() {
        let place = place(BookFormat::Epub, asked);
        reply(&setup.app.main(), &asked["requestId"], place).unwrap();
    }
    for (calling, text) in calls.into_iter().zip(["a cold night", "Capitu laughed"]) {
        let answer = calling.join().unwrap().unwrap();
        assert_eq!(answer["bookContent"]["quote"], text);
    }
    assert_eq!(setup.highlights(&id).len(), 2);
}

#[test]
fn a_passage_already_highlighted_is_left_as_it_is() {
    let setup = setup("already");
    for format in FORMATS {
        let id = setup.book(format);
        let args = json!({ "text": "Capitu laughed", "color": "green", "note": "mine" });
        let first = setup.made(format, &id, args);
        while setup
            .changes
            .recv_timeout(Duration::from_millis(100))
            .is_ok()
        {}
        let args = json!({ "text": "Capitu laughed", "color": "blue", "note": "other" });
        let (answer, _) = setup.call_placed(&id, args, |asked| place(format, asked));
        let answer = answer.unwrap();
        assert_eq!(
            (&answer["created"], &answer["reason"], &answer["id"]),
            (&json!(false), &json!("already_highlighted"), &first["id"]),
            "{format:?}"
        );
        assert_eq!(answer["color"], "green");
        assert_eq!(answer["bookContent"]["note"], "mine");
        assert_eq!(setup.highlights(&id), [first], "{format:?}");
        let told = setup.changes.recv_timeout(Duration::from_millis(100));
        assert!(told.is_err(), "nothing changed");
    }
}

// --- The review of T67 ---

#[test]
fn a_beginning_that_repeats_before_the_end_is_repeated() {
    let setup = setup("beginnings");
    let text = "The man sat. He slept. The man stood and left the room. End.";
    let id = setup.book_of(BookFormat::Epub, &[text]);
    let args = json!({ "text": "The man", "until": "left the room." });
    let answer = setup.call(&id, args.clone()).unwrap_or_default();
    assert_eq!(answer["reason"], "repeated", "{answer}");
    assert_eq!(answer["total"], 2);
    setup.assert_untouched(&id);
    let mut args = args;
    args["occurrence"] = json!(2);
    let made = setup.made(BookFormat::Epub, &id, args);
    assert_eq!(made["quote"], "The man stood and left the room.");
}

#[test]
fn pages_with_only_signs_are_left_out() {
    let setup = setup("signs");
    let pages = ["* * *", "It begins", "* * *", "and ends."];
    let whole = json!({ "text": "It begins", "until": "and ends." });
    // From the signs before it, too.
    let from_signs = json!({ "text": "* * * It begins", "until": "and ends." });
    for args in [whole, from_signs] {
        let id = setup.book_of(BookFormat::Pdf, &pages);
        let (answer, asked) = setup.call_placed(&id, args, |asked| place(BookFormat::Pdf, asked));
        let parts = asked["parts"].as_array().cloned().unwrap_or_default();
        let pages: Vec<_> = parts.iter().map(|part| &part["segment"]).collect();
        assert_eq!(pages, [&json!(1), &json!(3)], "{asked}");
        answer.expect("it is placed");
        let changed = setup.changes.recv_timeout(Duration::from_secs(1));
        changed.expect("the window is told");
    }
    // Nothing else to highlight: the window is not even asked.
    let id = setup.book_of(BookFormat::Pdf, &pages);
    let answer = setup.call(&id, json!({ "page": 1 }));
    assert_eq!(answer, refused("passage_not_found"));
    setup.assert_untouched(&id);
}

#[test]
fn a_mark_at_the_start_of_a_chapter_is_a_space() {
    let setup = setup("mark");
    for format in [BookFormat::Epub, BookFormat::Pdf] {
        let id = setup.book_of(format, &["\u{FEFF}\nIt was night.\u{FEFF}"]);
        let args = json!({ "chapter": 1 });
        let (answer, asked) = setup.call_placed(&id, args, |asked| place(format, asked));
        let part = json!({ "segment": 0, "start": 2, "end": 15, "text": "It was night." });
        assert_eq!(asked["parts"], json!([part]), "{format:?}");
        answer.expect("it is placed");
    }
}

#[test]
fn a_book_with_fixed_pages_has_its_own_answer() {
    let setup = setup("fixed");
    let id = setup.book(BookFormat::Epub);
    let args = json!({ "text": "Capitu laughed" });
    let (answer, _) = setup.call_placed(&id, args, |_| json!("fixed_layout"));
    assert_eq!(answer, refused("book_not_highlightable"));
    setup.assert_untouched(&id);
}

#[test]
fn too_many_passages_at_once_are_refused_and_the_other_tools_still_answer() {
    let setup = setup("busy");
    let id = setup.book(BookFormat::Epub);
    let start = Instant::now();
    let calls: Vec<_> = (0..10)
        .map(|_| {
            let (connection, id) = (setup.connection.clone(), id.clone());
            thread::spawn(move || {
                let answer = call(&connection, &id, json!({ "text": "Capitu laughed" }));
                (answer, start.elapsed())
            })
        })
        .collect();
    let mut asked = Vec::new();
    while let Ok(one) = setup.asked.recv_timeout(Duration::from_secs(1)) {
        asked.push(one);
    }
    assert_eq!(asked.len(), 2, "the window is asked for two at a time");
    let listed = bridge::call(
        &setup.connection,
        "read_chapter",
        json!({ "chapter": 1, "cursor": null }),
    );
    assert!(listed.is_ok(), "{listed:?}");
    for asked in &asked {
        let place = place(BookFormat::Epub, asked);
        reply(&setup.app.main(), &asked["requestId"], place).unwrap();
    }
    let answers: Vec<_> = calls.into_iter().map(|call| call.join().unwrap()).collect();
    let busy = answers
        .iter()
        .filter(|(answer, _)| *answer == refused("reader_busy"));
    assert_eq!(busy.count(), 8, "{answers:?}");
    assert!(
        answers
            .iter()
            .all(|(_, took)| *took < Duration::from_secs(8))
    );
    // The places are free again.
    setup.made(BookFormat::Epub, &id, json!({ "text": "a cold night" }));
}

#[test]
fn what_the_app_does_before_asking_counts_in_the_wait() {
    let setup = setup("slow");
    let id = setup.book(BookFormat::Epub);
    let app = setup.app.0.handle().clone();
    let (held, holding) = channel();
    let slow = id.clone();
    // Something else keeps the text of the books for six seconds.
    let keeping = thread::spawn(move || {
        let database = app.state::<Database>();
        let content = &database.store().unwrap().content;
        let scanned = content.scan(&slow, 0, |_, _| {
            held.send(()).unwrap();
            thread::sleep(Duration::from_secs(6));
            false
        });
        scanned.unwrap();
    });
    holding.recv().unwrap();
    let start = Instant::now();
    let args = json!({ "text": "Capitu laughed" });
    let (answer, asked) = setup.call_while(&id, args, |asked, window| {
        // Eleven seconds after the call: too close to when the sidecar gives up.
        thread::sleep(Duration::from_secs(5));
        let _ = reply(window, &asked["requestId"], place(BookFormat::Epub, asked));
    });
    keeping.join().unwrap();
    assert_eq!(answer, refused("reader_not_responding"));
    assert!(start.elapsed() < WAIT, "{:?}", start.elapsed());
    // The window knows how much was left.
    let left = asked["waitMs"].as_u64();
    assert!(left.is_some_and(|left| left < 5_000), "{asked}");
    setup.assert_untouched(&id);
}

// --- The command ---

#[test]
fn only_the_main_window_answers() {
    let setup = setup("window");
    let other = setup.app.open("other");
    let body = json!({ "requestId": "x", "place": null });
    assert_denied_by_acl(
        setup
            .app
            .invoke_from(LOCAL_URL, &other, "place_passage", body),
    );
}
