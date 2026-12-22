//! The pages the publisher printed, read from the EPUB file.

mod common;

use std::io::Cursor;

use common::{CHAPTER_2, Epub, NAV, OPF, chapter};
use readyomu_domain::{Location, PageMark};
use readyomu_formats::EpubFiles;

fn marks(epub: &Epub) -> Vec<PageMark> {
    let mut files = EpubFiles::open(Cursor::new(epub.bytes())).expect("zip opens");
    files.page_marks().expect("marks are read")
}

fn mark(label: &str, segment: u32, offset: u32) -> PageMark {
    PageMark {
        label: label.into(),
        at: Location { segment, offset },
    }
}

/// Chapter 1 has the text `abcd😀 ef` with two page breaks inside; chapter 2 is `Do livro.`
fn with_page_list(list: &str) -> Epub {
    let body = r#"<p>ab<span id="p10"/>cd😀<span id="p11"/> ef</p>"#;
    let nav = NAV.replace("</body>", &format!("{list}</body>"));
    Epub::valid()
        .file("OEBPS/nav.xhtml", nav)
        .file("OEBPS/Text/chapter 1.xhtml", chapter(body))
}

const PAGE_LIST: &str = r##"<nav epub:type="page-list"><ol>
    <li><a href="Text/chapter%201.xhtml#p10">10</a></li>
    <li><a href="Text/chapter%201.xhtml#p11"><span>11</span></a></li>
    <li><a href="Text/ch2.xhtml">xii</a></li>
  </ol></nav>"##;

#[test]
fn the_page_list_of_the_nav_gives_each_page_where_it_starts() {
    let found = marks(&with_page_list(PAGE_LIST));
    // The offsets count UTF-16 units (the emoji is two), and a page that starts on a
    // space starts at the text after it, as the reader places it.
    let expected = [mark("10", 0, 2), mark("11", 0, 7), mark("xii", 1, 0)];
    assert_eq!(found, expected);
}

#[test]
fn the_page_list_of_the_ncx_is_used_in_an_epub_2() {
    let opf = OPF
        .replace(r#" properties="nav""#, "")
        .replace(
            "</manifest>",
            r#"<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest>"#,
        )
        .replace("<spine>", r#"<spine toc="ncx">"#);
    let ncx = r#"<?xml version="1.0"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>
  <navPoint id="n1"><navLabel><text>Capítulo</text></navLabel><content src="Text/ch2.xhtml"/></navPoint>
</navMap><pageList>
  <pageTarget id="pt1" type="normal" value="7"><navLabel><text>7</text></navLabel><content src="Text/chapter%201.xhtml#p11"/></pageTarget>
  <pageTarget id="pt2" type="normal" value="8"><navLabel><text> 8 </text></navLabel><content src="Text/ch2.xhtml"/></pageTarget>
</pageList></ncx>"#;
    let epub = with_page_list("")
        .file("OEBPS/content.opf", opf)
        .file("OEBPS/toc.ncx", ncx);
    assert_eq!(marks(&epub), [mark("7", 0, 7), mark("8", 1, 0)]);
}

#[test]
fn a_book_without_a_page_list_has_no_marks() {
    assert_eq!(marks(&Epub::valid()), []);
}

#[test]
fn a_target_that_cannot_be_placed_is_dropped_or_starts_its_file() {
    let list = r##"<nav epub:type="page-list"><ol>
        <li><a href="Text/chapter%201.xhtml#nowhere">3</a></li>
        <li><a href="Text/not-in-the-spine.xhtml">4</a></li>
        <li><a href="https://example.com/x.xhtml">5</a></li>
        <li><a href="Text/ch2.xhtml#p10">6</a></li>
        <li><a href="Text/ch2.xhtml"></a></li>
      </ol></nav>"##;
    let epub = with_page_list(list).file("OEBPS/Text/ch2.xhtml", CHAPTER_2);
    // An id that is not in the file is the start of the file; a file outside the spine,
    // outside the book or a page without a name is dropped.
    assert_eq!(marks(&epub), [mark("3", 0, 0), mark("6", 1, 0)]);
}

#[test]
fn the_page_list_is_not_the_table_of_contents() {
    // Only the nav typed `page-list` counts, wherever it is among the navs.
    let list = format!(
        r#"<nav epub:type="other"><ol><li><a href="Text/ch2.xhtml">no</a></li></ol></nav>{PAGE_LIST}"#
    );
    assert_eq!(marks(&with_page_list(&list)).len(), 3);
}

#[test]
fn a_hostile_label_or_a_run_of_spaces_stays_cheap() {
    let long = "9".repeat(5000);
    let list = format!(
        r##"<nav epub:type="page-list"><ol><li><a href="Text/ch2.xhtml">{long}</a></li></ol></nav>"##
    );
    let spaces = " ".repeat(100_000);
    let body = format!(r#"<span id="p10"/>{spaces}x"#);
    let epub = with_page_list(&list).file("OEBPS/Text/ch2.xhtml", chapter(&body));
    let found = marks(&epub);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].label.len(), 1000);
    assert!(found[0].at.offset <= 1024);

    let ncx_label = r#"<pageTarget><navLabel><text>7</text></navLabel><content src="Text/ch2.xhtml"/><content src="Text/ch2.xhtml"/></pageTarget>"#;
    let opf = OPF
        .replace(r#" properties="nav""#, "")
        .replace(
            "</manifest>",
            r#"<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest>"#,
        )
        .replace("<spine>", r#"<spine toc="ncx">"#);
    let ncx = format!("<ncx><pageList>{ncx_label}</pageList></ncx>");
    let epub = with_page_list("")
        .file("OEBPS/content.opf", opf)
        .file("OEBPS/toc.ncx", ncx);
    // The label belongs to the first target of its point only.
    assert_eq!(marks(&epub), [mark("7", 1, 0)]);
}
