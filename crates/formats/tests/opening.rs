//! The text of the sheet shown as the cover of a book without one.

mod common;

use std::io::Cursor;

use common::{Epub, OPF, chapter};
use readyomu_formats::{EpubFiles, MAX_OPENING_CHARS, OpeningParagraph, txt_opening};

fn heading(text: &str) -> OpeningParagraph {
    OpeningParagraph {
        heading: true,
        text: text.into(),
    }
}

fn body(text: &str) -> OpeningParagraph {
    OpeningParagraph {
        heading: false,
        text: text.into(),
    }
}

fn epub(epub: &Epub) -> Vec<OpeningParagraph> {
    let mut files = EpubFiles::open(Cursor::new(epub.bytes())).unwrap();
    files.opening().unwrap()
}

fn first_chapter(html: &str) -> Vec<OpeningParagraph> {
    epub(&Epub::valid().file("OEBPS/Text/chapter 1.xhtml", chapter(html)))
}

fn chars(opening: &[OpeningParagraph]) -> usize {
    opening.iter().map(|each| each.text.chars().count()).sum()
}

#[test]
fn txt_is_split_by_blank_lines() {
    let text = "O FAROL\r\n\r\nEra uma vez\r\num  farol.\r\n \r\n\r\nFim.";
    let expected = [body("O FAROL"), body("Era uma vez um farol."), body("Fim.")];
    assert_eq!(txt_opening(text.as_bytes()), expected);
}

#[test]
fn txt_without_blank_lines_has_a_paragraph_per_line() {
    assert_eq!(txt_opening(b"Um\nDois\n"), [body("Um"), body("Dois")]);
}

/// Only the first bytes of the file are read, wherever they end.
#[test]
fn txt_cut_inside_a_character_is_still_utf8() {
    let text = "Café e pão".as_bytes();
    let cut = &text[..text.len() - 2];
    assert_eq!(txt_opening(cut), [body("Café e p")]);
}

#[test]
fn txt_in_an_old_encoding_is_read_too() {
    assert_eq!(txt_opening(b"p\xE3o e caf\xE9"), [body("pão e café")]);
}

#[test]
fn txt_without_text_has_no_opening() {
    assert_eq!(txt_opening(b""), []);
    assert_eq!(txt_opening(b" \r\n\r\n\t "), []);
}

#[test]
fn stops_when_the_sheet_is_full() {
    let long = "palavra ".repeat(2000);
    assert_eq!(chars(&txt_opening(long.as_bytes())), MAX_OPENING_CHARS);
    let paragraphs = "ção\n\n".repeat(2000);
    assert_eq!(
        chars(&txt_opening(paragraphs.as_bytes())),
        MAX_OPENING_CHARS
    );
    let html = format!("<h1>Um</h1><p>{long}</p><p>depois</p>");
    assert_eq!(chars(&first_chapter(&html)), MAX_OPENING_CHARS);
}

#[test]
fn epub_keeps_headings_and_paragraphs_apart() {
    let opening = first_chapter(
        "<div><h2>Capítulo <em>I</em></h2><p>Uma noite\n  destas&#8230; &amp; trem.</p>Solto<br/>aqui</div>",
    );
    let expected = [
        heading("Capítulo I"),
        body("Uma noite destas… & trem."),
        body("Solto"),
        body("aqui"),
    ];
    assert_eq!(opening, expected);
}

/// The book is not trusted: only its text goes to the sheet.
#[test]
fn epub_scripts_styles_and_pictures_are_left_out() {
    let opening = first_chapter(
        "<style>p{}</style><script>alert(1)</script><p onclick='x()'>Texto<img src='http://a/b.png' alt='x'/></p>\
         <p>&lt;b&gt;</p>",
    );
    assert_eq!(opening, [body("Texto"), body("<b>")]);
}

#[test]
fn epub_skips_chapters_without_text() {
    let picture = chapter("<div><img src='a.png'/></div>");
    let book = Epub::valid().file("OEBPS/Text/chapter 1.xhtml", picture);
    assert_eq!(epub(&book), [body("Do livro.")]);
    // The spine may name a file the zip does not have.
    let missing = Epub::valid().without("OEBPS/Text/chapter 1.xhtml");
    assert_eq!(epub(&missing), [body("Do livro.")]);
}

#[test]
fn epub_without_text_has_no_opening() {
    let empty = Epub::valid()
        .file("OEBPS/Text/chapter 1.xhtml", chapter(""))
        .file("OEBPS/Text/ch2.xhtml", chapter(" "));
    assert_eq!(epub(&empty), []);
}

/// A chapter of many megabytes is not read whole to show its first lines.
#[test]
fn epub_reads_only_the_start_of_a_chapter() {
    let late = format!("<p>{}</p><p>longe</p>", " ".repeat(1024 * 1024));
    assert_eq!(first_chapter(&late), [body("Do livro.")]);
}

#[test]
fn epub_looks_only_at_the_first_chapters() {
    let items: String = (0..50)
        .map(|n| {
            format!(r#"<item id="e{n}" href="e{n}.xhtml" media-type="application/xhtml+xml"/>"#)
        })
        .collect();
    let refs: String = (0..50)
        .map(|n| format!(r#"<itemref idref="e{n}"/>"#))
        .collect();
    let opf = OPF
        .replace("<manifest>", &format!("<manifest>{items}"))
        .replace("<spine>", &format!("<spine>{refs}"));
    let book = (0..50).fold(Epub::valid().file("OEBPS/content.opf", opf), |book, n| {
        book.file(&format!("OEBPS/e{n}.xhtml"), chapter(""))
    });
    assert_eq!(epub(&book), []);
}
