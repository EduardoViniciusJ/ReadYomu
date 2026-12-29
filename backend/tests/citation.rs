//! The citation commands, called the way the window calls them.

mod common;
#[path = "../../crates/formats/tests/common/mod.rs"]
mod fixtures;

use std::{
    fs,
    path::{Path, PathBuf},
};

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::BookFormat;
use readyomu_lib::import::{library_dir, original_path};
use readyomu_lib::store::{Database, NewBook, Segment, Store, TocEntry, new_id};
use serde_json::{Value, json};
use tauri::Manager;

struct Setup {
    app: TestApp,
    dir: PathBuf,
}

fn setup(test: &str) -> Setup {
    let dir = data_dir(&format!("citation-{test}"));
    let app = TestApp::start(&dir);
    Setup { app, dir }
}

impl Setup {
    fn store(&self) -> &Store {
        self.app.0.state::<Database>().inner().store().unwrap()
    }

    fn add_with_id(&self, id: &str, format: BookFormat, author: Option<&str>) {
        let book = NewBook {
            id: id.into(),
            file_hash: format!("hash of {id}"),
            format,
            title: "Título do arquivo".into(),
            author: author.map(Into::into),
            language: None,
            page_count: (format == BookFormat::Pdf).then_some(9),
            has_cover: false,
            needs_ocr: false,
        };
        self.store().library.add_book(&book).unwrap();
    }

    fn add(&self, format: BookFormat) -> String {
        let id = new_id();
        self.add_with_id(&id, format, Some("Machado de Assis"));
        id
    }

    /// Text of 3000 characters a segment, so the estimate would give a page to any place.
    fn text(&self, id: &str, toc: &[(u32, &str)]) {
        let segment = Segment {
            text: "a".repeat(3000),
            ..Segment::default()
        };
        let entry = |(segment, title): &(u32, &str)| TocEntry {
            depth: 0,
            title: (*title).into(),
            segment: *segment,
            fragment: None,
        };
        let toc: Vec<_> = toc.iter().map(entry).collect();
        let segments = vec![segment.clone(), segment.clone(), segment];
        self.store().content.save(id, 1, &segments, &toc).unwrap();
    }

    fn file(&self, id: &str, bytes: &[u8]) {
        let path = original_path(&library_dir(&self.dir), id, BookFormat::Epub);
        fs::create_dir_all(Path::new(&path).parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    fn call(&self, cmd: &str, body: Value) -> Result<Value, Value> {
        self.app.invoke(cmd, body)
    }

    fn draft(&self, id: &str, from: (u32, u32), to: Option<(u32, u32)>, printed: Value) -> Value {
        let point = |(segment, offset)| json!({ "segment": segment, "offset": offset });
        let body = json!({
            "bookId": id, "from": point(from), "to": to.map(point), "printed": printed,
        });
        self.call("get_citation", body).unwrap()
    }

    fn locator(&self, id: &str, from: (u32, u32), to: Option<(u32, u32)>) -> Value {
        self.draft(id, from, to, Value::Null)["locator"].clone()
    }

    fn save(&self, id: &str, citation: Value) -> Result<Value, Value> {
        self.call(
            "save_citation",
            json!({ "bookId": id, "citation": citation }),
        )
    }
}

fn citation() -> Value {
    json!({
        "authors": [{ "family": "Assis", "given": "Machado de" }],
        "title": "Dom Casmurro", "subtitle": "", "edition": 2,
        "place": "Rio de Janeiro", "publisher": "Garnier", "year": 1899, "firstSheet": null
    })
}

fn with(key: &str, value: Value) -> Value {
    let mut all = citation();
    all[key] = value;
    all
}

fn format(id: &str, citation: Value, style: &str) -> Value {
    json!({
        "bookId": id, "citation": citation, "style": style,
        "quote": "Uma frase.", "locator": { "kind": "pages", "first": "10", "last": null },
    })
}

fn pages(first: &str, last: Value) -> Value {
    json!({ "kind": "pages", "first": first, "last": last })
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

fn commands(id: &str) -> [(&'static str, Value); 3] {
    let at = json!({ "segment": 0, "offset": 0 });
    [
        (
            "get_citation",
            json!({ "bookId": id, "from": at, "to": null, "printed": null }),
        ),
        (
            "save_citation",
            json!({ "bookId": id, "citation": citation() }),
        ),
        ("format_citation", format(id, citation(), "abnt")),
    ]
}

#[test]
fn what_the_user_fills_is_kept_after_a_restart() {
    let setup = setup("saved");
    let id = setup.add(BookFormat::Txt);
    assert_eq!(setup.draft(&id, (0, 0), None, Value::Null)["saved"], false);
    setup.save(&id, citation()).unwrap();
    setup.save(&id, with("publisher", json!("Outra"))).unwrap();

    let again = Setup {
        app: TestApp::start(&setup.dir),
        dir: setup.dir.clone(),
    };
    let draft = again.draft(&id, (0, 0), None, Value::Null);
    assert_eq!(draft["saved"], true);
    assert_eq!(draft["citation"], with("publisher", json!("Outra")));
}

#[test]
fn removing_the_book_takes_what_was_filled() {
    let setup = setup("removed");
    let id = setup.add(BookFormat::Txt);
    setup.save(&id, citation()).unwrap();
    setup
        .call("remove_book", json!({ "bookId": id, "keepNotes": false }))
        .unwrap();
    setup.add_with_id(&id, BookFormat::Txt, None);
    assert_eq!(setup.draft(&id, (0, 0), None, Value::Null)["saved"], false);
}

#[test]
fn bad_input_is_refused_and_saves_nothing() {
    let setup = setup("bad-input");
    let id = setup.add(BookFormat::Txt);
    assert_eq!(
        setup.save(&id, with("year", json!(999))),
        code("invalid_citation")
    );
    assert_eq!(setup.draft(&id, (0, 0), None, Value::Null)["saved"], false);
    let body = format(&id, with("year", Value::Null), "abnt");
    assert_eq!(
        setup.call("format_citation", body),
        code("incomplete_citation")
    );
    let missing = new_id();
    for (bad, expected) in [("../x", "invalid_book_id"), (missing.as_str(), "not_found")] {
        for (cmd, body) in commands(bad) {
            assert_eq!(setup.call(cmd, body), code(expected), "{cmd} {bad}");
        }
    }
}

#[test]
fn only_the_local_main_window_may_call_the_commands() {
    let setup = setup("acl");
    let id = setup.add(BookFormat::Txt);
    let other = setup.app.open("other");
    let main = setup.app.main();
    for (cmd, body) in commands(&id) {
        for (url, window) in [(LOCAL_URL, &other), ("https://example.com", &main)] {
            assert_denied_by_acl(setup.app.invoke_from(url, window, cmd, body.clone()));
        }
    }
}

#[test]
fn the_reference_follows_the_book_and_the_language_of_the_app() {
    let setup = setup("format");
    let id = setup.add(BookFormat::Epub);
    let abnt = setup
        .call("format_citation", format(&id, citation(), "abnt"))
        .unwrap();
    assert_eq!(
        abnt["quotation"]["text"],
        "“Uma frase” (Assis, 1899, p. 10)."
    );
    let reference = abnt["reference"]["text"].as_str().unwrap();
    assert!(reference.ends_with("1899. E-book."), "{reference}");
    setup
        .call("set_ui_language", json!({ "language": "en" }))
        .unwrap();
    let body = format(&id, with("year", Value::Null), "apa");
    let apa = setup.call("format_citation", body).unwrap();
    assert_eq!(
        apa["reference"]["text"],
        "Assis, M. de. (n.d.). Dom Casmurro (2nd ed.). Garnier."
    );
}

/// Chapters `abcd😀 ef` and `Do livro.`, with printed pages 10, 11 and xii.
fn epub(with_pages: bool) -> Vec<u8> {
    let list = r##"<nav epub:type="page-list"><ol>
        <li><a href="Text/chapter%201.xhtml#p10">10</a></li>
        <li><a href="Text/chapter%201.xhtml#p11">11</a></li>
        <li><a href="Text/ch2.xhtml">xii</a></li>
      </ol></nav>"##;
    let list = if with_pages { list } else { "" };
    let body = r#"<p>ab<span id="p10"/>cd😀<span id="p11"/> ef</p>"#;
    let nav = fixtures::NAV.replace("</body>", &format!("{list}</body>"));
    let language = "<dc:language>pt-BR</dc:language>";
    let imprint =
        format!("{language}<dc:publisher>Editora Azul</dc:publisher><dc:date>2019-03-01</dc:date>");
    fixtures::Epub::valid()
        .opf(language, &imprint)
        .file("OEBPS/nav.xhtml", nav)
        .file("OEBPS/Text/chapter 1.xhtml", fixtures::chapter(body))
        .bytes()
}

#[test]
fn an_epub_is_cited_by_the_printed_page() {
    let setup = setup("epub-pages");
    let id = setup.add(BookFormat::Epub);
    setup.file(&id, &epub(true));
    assert_eq!(setup.locator(&id, (0, 8), None), pages("11", Value::Null));
    assert_eq!(
        setup.locator(&id, (0, 8), Some((0, 9))),
        pages("11", Value::Null)
    );
    assert_eq!(
        setup.locator(&id, (0, 8), Some((1, 3))),
        pages("11", json!("xii"))
    );
}

#[test]
fn without_printed_pages_the_chapter_is_given_and_never_the_estimate() {
    let setup = setup("chapter");
    let id = setup.add(BookFormat::Epub);
    setup.file(&id, &epub(false));
    setup.text(&id, &[(1, "Capítulo 2")]);
    let chapter = json!({ "kind": "chapter", "title": "Capítulo 2" });
    assert_eq!(setup.locator(&id, (2, 100), None), chapter);
    // Before the first entry of the table of contents, and in a TXT without one.
    let none = json!({ "kind": "none" });
    assert_eq!(setup.locator(&id, (0, 100), None), none);
    let txt = setup.add(BookFormat::Txt);
    setup.text(&txt, &[]);
    assert_eq!(setup.locator(&txt, (2, 100), None), none);
}

#[test]
fn a_pdf_is_cited_by_its_labels_or_by_the_sheet_the_user_corrected() {
    let setup = setup("pdf");
    let id = setup.add(BookFormat::Pdf);
    assert_eq!(setup.locator(&id, (2, 0), None), pages("3", Value::Null));
    assert_eq!(
        setup.locator(&id, (2, 0), Some((3, 5))),
        pages("3", json!("4"))
    );
    let labels = json!({ "first": "xiv", "last": "xv" });
    let draft = setup.draft(&id, (2, 0), Some((3, 0)), labels.clone());
    assert_eq!(draft["locator"], pages("xiv", json!("xv")));
    // Only the number of the sheet itself is a suggestion the window has to flag.
    assert_eq!(draft["sheet"], false);
    assert_eq!(setup.draft(&id, (2, 0), None, Value::Null)["sheet"], true);

    // Page 1 of the book is the third sheet: it wins over what the file says.
    setup.save(&id, with("firstSheet", json!(3))).unwrap();
    let draft = setup.draft(&id, (4, 0), None, labels.clone());
    assert_eq!(draft["locator"], pages("3", Value::Null));
    // Before page 1 the number is unknown, unless the file names it.
    assert_eq!(setup.locator(&id, (1, 0), None), json!({ "kind": "none" }));
    let draft = setup.draft(&id, (1, 0), None, labels);
    assert_eq!(draft["locator"], pages("xiv", json!("xv")));
}

#[test]
fn the_file_suggests_only_what_it_says() {
    let setup = setup("suggestions");
    let id = setup.add(BookFormat::Epub);
    setup.file(&id, &epub(false));
    // The full name is not turned around: the user puts the surname in its place.
    let expected = json!({
        "authors": [{ "family": "", "given": "Machado de Assis" }],
        "title": "Título do arquivo", "subtitle": "", "edition": null,
        "place": "", "publisher": "Editora Azul", "year": 2019, "firstSheet": null
    });
    let draft = setup.draft(&id, (0, 0), None, Value::Null);
    assert_eq!(draft["citation"], expected);

    let pdf = new_id();
    setup.add_with_id(&pdf, BookFormat::Pdf, None);
    let draft = setup.draft(&pdf, (0, 0), None, Value::Null);
    assert_eq!(draft["citation"]["authors"], json!([]));
    assert_eq!(draft["citation"]["publisher"], "");
    assert_eq!(draft["citation"]["year"], Value::Null);
}

#[test]
fn a_passage_that_ends_at_a_break_stays_on_the_page_of_its_last_character() {
    let setup = setup("exclusive-end");
    let id = setup.add(BookFormat::Epub);
    setup.file(&id, &epub(true));
    // Page 11 starts at 7, and page xii at the start of the second chapter.
    let ten = pages("10", Value::Null);
    assert_eq!(setup.locator(&id, (0, 3), Some((0, 7))), ten);
    let eleven = pages("11", Value::Null);
    assert_eq!(setup.locator(&id, (0, 8), Some((1, 0))), eleven);
    // Never before where it starts.
    assert_eq!(setup.locator(&id, (0, 7), Some((0, 7))), eleven);
    let pdf = setup.add(BookFormat::Pdf);
    let third = pages("3", Value::Null);
    assert_eq!(setup.locator(&pdf, (2, 0), Some((3, 0))), third);
}

/// One file with two chapters: `Um` starts at 0 and `Dois` at 10.
fn two_chapters_in_a_file(setup: &Setup, second: &str) -> String {
    let id = setup.add(BookFormat::Epub);
    let body = r#"<h1 id="a">Um</h1><p>aaaaaaaa</p><h1 id="b">Dois</h1><p>bbbbbbbb</p>"#;
    let book = fixtures::Epub::valid()
        .file("OEBPS/Text/chapter 1.xhtml", fixtures::chapter(body))
        .bytes();
    setup.file(&id, &book);
    let entry = |title: &str, fragment: &str| TocEntry {
        depth: 0,
        title: title.into(),
        segment: 0,
        fragment: Some(fragment.into()),
    };
    let segment = Segment {
        text: "a".repeat(22),
        ..Segment::default()
    };
    let toc = [entry("Um", "a"), entry("Dois", second)];
    let segments = [segment.clone(), segment];
    let content = &setup.store().content;
    content.save(&id, 1, &segments, &toc).unwrap();
    id
}

#[test]
fn chapters_in_one_file_are_told_apart_by_where_they_start() {
    let setup = setup("fragments");
    let id = two_chapters_in_a_file(&setup, "b");
    let chapter = |title: &str| json!({ "kind": "chapter", "title": title });
    assert_eq!(setup.locator(&id, (0, 4), None), chapter("Um"));
    assert_eq!(setup.locator(&id, (0, 15), None), chapter("Dois"));
    assert_eq!(setup.locator(&id, (1, 0), None), chapter("Dois"));
}

#[test]
fn a_chapter_that_cannot_be_placed_is_left_for_the_user() {
    let setup = setup("lost-fragment");
    let id = two_chapters_in_a_file(&setup, "gone");
    let none = json!({ "kind": "none" });
    assert_eq!(setup.locator(&id, (0, 4), None), none);
    assert_eq!(setup.locator(&id, (1, 0), None), none);
}
