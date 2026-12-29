//! Publisher and year of an EPUB, read from the file.

mod common;

use std::io::Cursor;

use common::Epub;
use readyomu_formats::{EpubFiles, Imprint};

const LANGUAGE: &str = "<dc:language>pt-BR</dc:language>";

fn imprint(metadata: &str) -> Imprint {
    let epub = Epub::valid().opf(LANGUAGE, &format!("{LANGUAGE}{metadata}"));
    let mut files = EpubFiles::open(Cursor::new(epub.bytes())).expect("zip opens");
    files.imprint().expect("metadata is read")
}

fn found(publisher: &str, year: u16) -> Imprint {
    Imprint {
        publisher: Some(publisher.into()),
        year: Some(year),
    }
}

#[test]
fn gives_the_publisher_and_the_year_of_the_date() {
    let metadata = "<dc:publisher>  Editora\n Azul &amp; Filhos </dc:publisher>\
        <dc:date>2019-03-01T10:00:00Z</dc:date>";
    assert_eq!(imprint(metadata), found("Editora Azul & Filhos", 2019));
}

#[test]
fn the_first_publisher_and_the_date_of_publication_win() {
    let metadata = "<dc:publisher>Primeira</dc:publisher><dc:publisher>Outra</dc:publisher>\
        <dc:date opf:event=\"modification\">2024</dc:date>\
        <dc:date opf:event=\"publication\">1899</dc:date>";
    assert_eq!(imprint(metadata), found("Primeira", 1899));
}

#[test]
fn what_the_book_does_not_say_is_left_empty() {
    assert_eq!(imprint(""), Imprint::default());
    let long = format!("<dc:publisher>{}</dc:publisher>", "a".repeat(501));
    for metadata in [
        "<dc:publisher> </dc:publisher><dc:date>ontem</dc:date>",
        "<dc:date>0101-01-01T00:00:00Z</dc:date>",
        "<dc:date>20190301</dc:date>",
        "<dc:date opf:event=\"conversion\">2019</dc:date>",
        &long,
    ] {
        assert_eq!(imprint(metadata), Imprint::default(), "{metadata}");
    }
}
