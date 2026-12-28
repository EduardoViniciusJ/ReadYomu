//! The board as a file of the user: what the window may write, and how.

mod common;

use std::{fs, path::Path};

use common::{LOCAL_URL, TestApp, base64, data_dir, invoke_raw, invoke_text};
use readyomu_domain::BookFormat;
use readyomu_lib::canvas_export::{self, BoardFile, MAX_EXPORT_BYTES};
use readyomu_lib::store::{Added, Database, NewBook, new_id};
use serde_json::{Value, json};
use tauri::Manager;

const PNG: &[u8] = b"\x89PNG\r\n\x1A\n\0\0\0\x0DIHDR\0\0\0\x04\0\0\0\x03\x08\x06\0\0\0";

/// An SVG with everything the app draws.
const BOARD: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
<defs><style>@font-face{font-family:"Inter";src:url(data:font/woff2;base64,d09GMg==)}</style>
<marker id="head"><path d="M0 0L9 4L0 8Z"/></marker><clipPath id="c1"><rect width="9" height="9"/></clipPath></defs>
<g clip-path="url(#c1)"><rect x="1" y="2" width="3" height="4" rx="10" fill="#ffffff"/><ellipse rx="4" ry="5"/>
<text x="10" y="20">a &lt;script&gt; &amp; &lt;foreignObject&gt; <tspan>onload=</tspan></text>
<image href="data:image/png;base64,iVBORw0KGgo=" width="4" height="3"/></g></svg>"##;

fn names(dir: &Path) -> Vec<String> {
    let entries = fs::read_dir(dir).unwrap();
    let mut names: Vec<_> = entries
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

fn svg(inside: &str) -> String {
    format!("<svg xmlns=\"http://www.w3.org/2000/svg\">{inside}</svg>")
}

#[test]
fn a_png_and_an_svg_of_the_app_are_taken() {
    assert_eq!(BoardFile::read(PNG), Ok(BoardFile::Png));
    assert_eq!(BoardFile::read(BOARD.as_bytes()), Ok(BoardFile::Svg));
    // What the window writes, from its own tests (`export.test.ts`).
    let drawn = include_bytes!("../../frontend/src/canvas/export/board.svg");
    assert_eq!(BoardFile::read(drawn), Ok(BoardFile::Svg));
    assert_eq!(BoardFile::Png.extension(), "png");
    assert_eq!(BoardFile::Svg.extension(), "svg");
}

#[test]
fn an_svg_that_could_run_something_is_refused() {
    for bad in [
        svg("<script>alert(1)</script>"),
        svg("<SCRIPT>alert(1)</SCRIPT>"),
        svg("<svg:script xmlns:svg=\"http://www.w3.org/2000/svg\"/>"),
        svg("<foreignObject><p>x</p></foreignObject>"),
        svg("<ForeignObject/>"),
        svg("<iframe src=\"https://example.com\"/>"),
        svg("<a href=\"https://example.com\"><rect/></a>"),
        svg("<animate attributeName=\"href\"/>"),
        svg("<use href=\"https://example.com/a.svg#b\"/>"),
        svg("<!-- <g> --><rect/>"),
        svg("<![CDATA[<script>]]>"),
        svg("< script>alert(1)</script>"),
        svg("<"),
        svg("<g onload=\"alert(1)\"/>"),
        svg("<g a=\"1\"ONLOAD=\"alert(1)\"/>"),
        svg("<g onload='alert(1)'/>"),
        svg("<image href=\"https://example.com/a.png\"/>"),
        svg("<image xlink:href=\"file:///C:/a.png\"/>"),
        svg("<style>@import \"https://example.com/a.css\";</style>"),
        svg("<style>rect{fill:url(https://example.com/a.svg)}</style>"),
        // What is between double quotes for one reader is not for another.
        svg("<g a='\"' onload='alert(1)' b='\"'/>"),
        svg("<g id=\"a\" onload='alert(1)' class=\"b\"/>"),
        svg("<image x=\"1\" href='https://example.com/a.png' y=\"2\"/>"),
        svg("<image href=\"data:image/svg+xml;base64,PHN2Zz4=\"/>"),
        svg("<rect style=\"fill:url(https://example.com/a.svg)\"/>"),
        svg("<rect fill=\"url(https://example.com/a.svg#b)\"/>"),
        svg("<rect fill=\"URL(https://example.com/a.svg#b)\"/>"),
        svg("<rect fill=\"url&#40;https://example.com/a.svg#b)\"/>"),
        svg("<rect fill=\"u\\72l(https://example.com/a.svg#b)\"/>"),
        svg("<rect fill=\"url(#a) url(https://example.com/a.svg)\"/>"),
        svg("<rect begin=\"0s\"/>"),
        svg("<style>@IMPORT \"https://example.com/a.css\";</style>"),
        svg("<style>@&#105;mport \"https://example.com/a.css\";</style>"),
        svg("<style>@\\69mport \"https://example.com/a.css\";</style>"),
        svg("<style>rect{fill:URL(https://example.com/a.svg)}</style>"),
        svg("<style>rect{fill:image-set(\"https://example.com/a.png\" 1x)}</style>"),
        svg("<style><g>@import \"https://example.com/a.css\";</g></style>"),
        svg("<style/><g/>@import \"https://example.com/a.css\";"),
        svg(
            "<style>@font-face{font-family:\"A\";src:url(data:font/woff2;base64,AA==),url(//example.com/a)}</style>",
        ),
        format!("<!DOCTYPE svg [<!ENTITY a \"b\">]>{}", svg("&a;")),
        format!(
            "<?xml-stylesheet href=\"https://example.com/a.css\"?>{}",
            svg("")
        ),
    ] {
        let result = BoardFile::read(bad.as_bytes());
        assert_eq!(result, Err("canvas_not_exported"), "{bad}");
    }
}

#[test]
fn what_is_not_a_board_is_refused() {
    for bad in [
        &b""[..],
        b"text",
        b"<html></html>",
        b"\xFF\xD8\xFF\xE0",
        b"MZ\x90\0",
        b"\x89PNG",
        b"<svg xmlns='http://www.w3.org/2000/svg'>\xFF\xFE</svg>",
    ] {
        let shown = String::from_utf8_lossy(bad);
        let result = BoardFile::read(bad);
        assert_eq!(result, Err("canvas_not_exported"), "{shown}");
    }
    let mut heavy = PNG.to_vec();
    heavy.resize(MAX_EXPORT_BYTES, 0);
    assert_eq!(BoardFile::read(&heavy), Ok(BoardFile::Png));
    heavy.push(0);
    assert_eq!(BoardFile::read(&heavy), Err("canvas_export_too_large"));
}

#[test]
fn the_file_has_the_title_of_the_book() {
    let name = |title: &str| canvas_export::file_name(title, BoardFile::Png);
    assert_eq!(name("Dom Casmurro"), "Dom Casmurro - Canvas.png");
    assert_eq!(name("../a:b?\n<c>"), "abc - Canvas.png");
    assert_eq!(name(" ... "), "Canvas.png");
    let svg = canvas_export::file_name("Ação", BoardFile::Svg);
    assert_eq!(svg, "Ação - Canvas.svg");
    assert!(name(&"é".repeat(300)).len() < 255);
}

#[test]
fn the_file_is_written_whole_over_the_old_one() {
    let dir = data_dir("canvas-export-write");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("board.png");
    fs::write(&path, "an older and longer file than the new one, by far").unwrap();
    canvas_export::write(&path, PNG).unwrap();
    assert_eq!(fs::read(&path).unwrap(), PNG);
    assert_eq!(names(&dir), ["board.png"]);
}

#[test]
fn a_failed_write_leaves_the_folder_as_it_was() {
    let dir = data_dir("canvas-export-failed");
    // Nothing can take the place of a folder that is not empty.
    let taken = dir.join("board.png");
    fs::create_dir_all(taken.join("inside")).unwrap();
    let result = canvas_export::write(&taken, PNG);
    assert_eq!(result, Err("canvas_not_exported"));
    assert_eq!(names(&dir), ["board.png"]);
    assert_eq!(names(&taken), ["inside"]);

    let nowhere = canvas_export::write(&dir.join("missing").join("a.png"), PNG);
    assert_eq!(nowhere, Err("canvas_not_exported"));
    assert_eq!(names(&dir), ["board.png"]);
}

/// All of this comes before the user is asked where to save. Who may call the command is
/// in `canvas_images.rs`.
#[test]
fn a_bad_book_or_file_is_refused_before_asking_where_to_save() {
    let app = TestApp::start(&data_dir("canvas-export-refused"));
    let book = NewBook {
        id: new_id(),
        file_hash: "h1".into(),
        format: BookFormat::Epub,
        title: "Livro".into(),
        author: None,
        language: None,
        page_count: None,
        has_cover: false,
        needs_ocr: false,
    };
    let database = app.0.state::<Database>();
    let library = &database.store().unwrap().library;
    assert_eq!(library.add_book(&book).unwrap(), Added::New);
    let export = |book: &str, bytes: &[u8]| {
        let headers = [("book-id", book)];
        let main = app.main();
        let answer = invoke_raw(LOCAL_URL, &main, "export_canvas", &headers, bytes.to_vec());
        answer.map(|_| ())
    };
    let code = |code: &str| Err::<(), Value>(json!({ "code": code }));
    assert_eq!(export("../x", PNG), code("invalid_book_id"));
    assert_eq!(export(&new_id(), PNG), code("not_found"));
    let script = svg("<script/>");
    let refused = code("canvas_not_exported");
    assert_eq!(export(&book.id, script.as_bytes()), refused);
    assert_eq!(export(&book.id, b""), refused);
    // As text, when the window cannot send bytes: the same rules, before any copy of it.
    let export_text = |text: String| {
        let headers = [("book-id", book.id.as_str())];
        invoke_text(&app.main(), "export_canvas", &headers, text).map(|_| ())
    };
    assert_eq!(export_text(base64(script.as_bytes())), refused);
    assert_eq!(export_text("not base64".into()), refused);
    let mut heavy = PNG.to_vec();
    heavy.resize(MAX_EXPORT_BYTES + 1, 0);
    let too_large = code("canvas_export_too_large");
    assert_eq!(export_text(base64(&heavy)), too_large);
    let as_json = app.invoke("export_canvas", json!({ "bookId": book.id }));
    assert!(as_json.is_err(), "{as_json:?}");
}
