//! The EPUB reader with good, broken and hostile books.

mod common;

use common::{Epub, NAV, OPF, PNG, chapter};
use readyomu_domain::{
    BookMetadata, Cover, ExtractedBook, FormatError, FormatReader, ImageKind, TocItem,
};
use readyomu_formats::EpubReader;

fn read(epub: &Epub) -> Result<ExtractedBook, FormatError> {
    EpubReader.read(&epub.bytes())
}

fn texts(book: &ExtractedBook) -> Vec<&str> {
    book.segments
        .iter()
        .map(|segment| segment.text.as_str())
        .collect()
}

fn toc_item(depth: u32, title: &str, segment: u32, fragment: Option<&str>) -> TocItem {
    TocItem {
        depth,
        title: title.into(),
        segment,
        fragment: fragment.map(Into::into),
    }
}

/// By name only: a `.epub` that is not a zip is then refused as `invalid_book`,
/// which tells the user more than "unsupported format".
#[test]
fn detects_epub_by_name() {
    let bytes = Epub::valid().bytes();
    assert!(EpubReader.detect("Dom Casmurro.epub", &bytes[..64]));
    assert!(EpubReader.detect("LIVRO.EPUB", &bytes[..64]));
    assert!(EpubReader.detect("broken.epub", b"plain text, not a zip"));
    assert!(!EpubReader.detect("book.txt", &bytes[..64]));
    assert!(!EpubReader.detect("epub", &bytes[..64]));
}

#[test]
fn valid_book_gives_metadata_cover_toc_and_text() {
    let book = read(&Epub::valid()).expect("valid EPUB is read");

    assert_eq!(
        book.metadata,
        BookMetadata {
            title: Some("Dom Casmurro".into()),
            author: Some("Machado de Assis".into()),
            language: Some("pt-BR".into()),
        }
    );
    assert_eq!(
        book.cover,
        Some(Cover {
            kind: ImageKind::Png,
            bytes: PNG.to_vec()
        })
    );
    assert_eq!(
        book.toc,
        vec![
            toc_item(0, "Do título", 0, None),
            toc_item(1, "Seção", 0, Some("s2")),
            toc_item(0, "Do livro", 1, None),
        ]
    );
    // Body text only, entities resolved; the head title is not part of the page.
    assert_eq!(
        texts(&book),
        ["Capítulo IUma noite destas\u{2026} & trem.", "Do livro."]
    );
    let hrefs: Vec<_> = book.segments.iter().map(|s| s.href.as_deref()).collect();
    assert_eq!(
        hrefs,
        [
            Some("OEBPS/Text/chapter 1.xhtml"),
            Some("OEBPS/Text/ch2.xhtml")
        ]
    );
}

#[test]
fn book_without_cover_has_none() {
    let epub = Epub::valid()
        .opf(r#" properties="cover-image""#, "")
        .without("OEBPS/Images/cover.png");
    let book = read(&epub).expect("book without cover is read");
    assert_eq!(book.cover, None);
    assert_eq!(book.segments.len(), 2);
}

#[test]
fn cover_that_is_not_a_raster_image_is_ignored() {
    let svg = r#"<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>"#;
    let epub = Epub::valid().file("OEBPS/Images/cover.png", svg);
    assert_eq!(read(&epub).unwrap().cover, None);
}

#[test]
fn book_without_toc_still_has_its_text() {
    let epub = Epub::valid()
        .opf(r#" properties="nav""#, "")
        .without("OEBPS/nav.xhtml");
    let book = read(&epub).expect("book without toc is read");
    assert_eq!(book.toc, []);
    assert_eq!(texts(&book).len(), 2);
}

#[test]
fn epub2_takes_the_cover_from_meta_and_the_toc_from_ncx() {
    let opf = OPF
        .replace(r#"version="3.0""#, r#"version="2.0""#)
        .replace(r#" properties="cover-image""#, "")
        .replace(r#" properties="nav""#, "")
        .replace(
            "</metadata>",
            r#"<meta name="cover" content="img"/></metadata>"#,
        )
        .replace(
            "</manifest>",
            r#"<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest>"#,
        )
        .replace("<spine>", r#"<spine toc="ncx">"#);
    let ncx = r#"<?xml version="1.0"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <navMap>
    <navPoint id="p1"><navLabel><text>Um</text></navLabel><content src="Text/chapter%201.xhtml"/>
      <navPoint id="p2"><navLabel><text>Um, parte 2</text></navLabel><content src="Text/chapter%201.xhtml#p2"/></navPoint>
    </navPoint>
    <navPoint id="p3"><navLabel><text>Dois</text></navLabel><content src="Text/ch2.xhtml"/></navPoint>
  </navMap>
</ncx>"#;
    let epub = Epub::valid()
        .without("OEBPS/nav.xhtml")
        .file("OEBPS/content.opf", opf)
        .file("OEBPS/toc.ncx", ncx);

    let book = read(&epub).expect("EPUB 2 is read");
    assert_eq!(book.cover.map(|cover| cover.kind), Some(ImageKind::Png));
    assert_eq!(
        book.toc,
        vec![
            toc_item(0, "Um", 0, None),
            toc_item(1, "Um, parte 2", 0, Some("p2")),
            toc_item(0, "Dois", 1, None),
        ]
    );
}

#[test]
fn script_and_style_are_not_text_and_the_book_is_accepted() {
    let body = r#"<p>Antes</p><script>steal(window.__TAURI__)</script><style>p{}</style><p onclick="x()">Depois</p><script src="evil.js"/>"#;
    let epub = Epub::valid().file("OEBPS/Text/ch2.xhtml", chapter(body));
    let book = read(&epub).expect("book with script is read");
    assert_eq!(texts(&book)[1], "AntesDepois");
}

#[test]
fn html_entities_unknown_to_xml_become_text() {
    let body = "<p>a&nbsp;b&mdash;c&eacute;&#x41;&unknown;</p>";
    let epub = Epub::valid().file("OEBPS/Text/ch2.xhtml", chapter(body));
    assert_eq!(
        texts(&read(&epub).unwrap())[1],
        "a\u{a0}b\u{2014}c\u{e9}A&unknown;"
    );
}

#[test]
fn malformed_chapter_keeps_the_text_read_before_the_error() {
    let broken = "<html><body><p>Começo</p><p>sem fim</div></body></html>";
    let epub = Epub::valid().file("OEBPS/Text/ch2.xhtml", broken);
    let book = read(&epub).expect("one broken chapter does not refuse the book");
    assert!(texts(&book)[1].starts_with("Começo"), "{:?}", texts(&book));
    assert_eq!(
        texts(&book)[0],
        "Capítulo IUma noite destas\u{2026} & trem."
    );
}

#[test]
fn spine_item_missing_from_the_zip_is_an_empty_segment() {
    // Segment numbers follow the spine, so a missing file must not shift them.
    let epub = Epub::valid().without("OEBPS/Text/chapter 1.xhtml");
    let book = read(&epub).expect("book with a missing chapter is read");
    assert_eq!(texts(&book), ["", "Do livro."]);
}

#[test]
fn zip_bomb_is_refused() {
    // 8 MiB of zeros compress to a few KiB: far above any real book's ratio.
    let bomb = vec![0_u8; 8 * 1024 * 1024];
    let epub = Epub::valid().file("OEBPS/Images/huge.png", bomb);
    assert_eq!(read(&epub), Err(FormatError::ArchiveLimitsExceeded));
}

#[test]
fn chapter_too_large_once_decompressed_is_refused() {
    let text = "Lorem ipsum dolor sit amet, consectetur adipiscing elit. ".repeat(700_000);
    let epub = Epub::valid().file("OEBPS/Text/ch2.xhtml", chapter(&text));
    assert_eq!(read(&epub), Err(FormatError::ArchiveLimitsExceeded));
}

#[test]
fn too_many_entries_are_refused() {
    let mut epub = Epub::valid();
    for n in 0..10_000 {
        epub = epub.file(&format!("OEBPS/x/{n}.txt"), "x");
    }
    assert_eq!(read(&epub), Err(FormatError::ArchiveLimitsExceeded));
}

#[test]
fn entry_names_that_could_escape_a_folder_are_refused() {
    let names = [
        "../evil.xhtml",
        "OEBPS/../../evil.xhtml",
        "/etc/passwd",
        "OEBPS\\..\\evil.xhtml",
        "C:/Windows/evil.dll",
        "C:evil.dll",
    ];
    for name in names {
        let epub = Epub::valid().file(name, "x");
        assert_eq!(read(&epub), Err(FormatError::UnsafeEntryName), "{name}");
    }
}

#[test]
fn href_that_leaves_the_book_is_never_followed() {
    let epub = Epub::valid()
        .opf("Text/ch2.xhtml", "../../ch2.xhtml")
        .file("ch2.xhtml", chapter("<p>fora</p>"));
    let book = read(&epub).expect("book is read");
    assert_eq!(texts(&book)[1], "");
}

#[test]
fn adobe_drm_is_refused() {
    let epub = Epub::valid().file("META-INF/rights.xml", "<rights/>");
    assert_eq!(read(&epub), Err(FormatError::DrmProtected));
}

fn encryption(algorithm: &str, uri: &str) -> String {
    format!(
        r#"<?xml version="1.0"?>
<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"
            xmlns:enc="http://www.w3.org/2001/04/xmlenc#">
  <enc:EncryptedData>
    <enc:EncryptionMethod Algorithm="{algorithm}"/>
    <enc:CipherData><enc:CipherReference URI="{uri}"/></enc:CipherData>
  </enc:EncryptedData>
</encryption>"#
    )
}

#[test]
fn encrypted_content_is_refused() {
    let xml = encryption(
        "http://www.w3.org/2001/04/xmlenc#aes128-cbc",
        "OEBPS/Text/ch2.xhtml",
    );
    let epub = Epub::valid().file("META-INF/encryption.xml", xml);
    assert_eq!(read(&epub), Err(FormatError::DrmProtected));
}

#[test]
fn font_obfuscation_is_not_drm() {
    let xml = encryption("http://www.idpf.org/2008/embedding", "OEBPS/Fonts/a.otf");
    let epub = Epub::valid().file("META-INF/encryption.xml", xml);
    assert!(read(&epub).is_ok());
}

#[test]
fn broken_containers_are_invalid_books() {
    let cases = [
        ("not a zip", b"just some text".to_vec()),
        (
            "no container",
            Epub::valid().without("META-INF/container.xml").bytes(),
        ),
        (
            "no package",
            Epub::valid().without("OEBPS/content.opf").bytes(),
        ),
        (
            "broken package",
            Epub::valid()
                .file("OEBPS/content.opf", "<package><metadata>")
                .bytes(),
        ),
    ];
    for (case, bytes) in cases {
        assert_eq!(
            EpubReader.read(&bytes),
            Err(FormatError::InvalidBook),
            "{case}"
        );
    }
}

#[test]
fn missing_metadata_is_none() {
    let epub = Epub::valid()
        .opf("<dc:title>Dom Casmurro</dc:title>", "")
        .file("OEBPS/nav.xhtml", NAV);
    let book = read(&epub).unwrap();
    assert_eq!(book.metadata.title, None);
    assert_eq!(book.metadata.author.as_deref(), Some("Machado de Assis"));
}

#[test]
fn package_with_a_huge_spine_is_refused() {
    let itemrefs = r#"<itemref idref="c2"/>"#.repeat(10_001);
    let epub = Epub::valid().opf(r#"<itemref idref="c2"/>"#, &itemrefs);
    assert_eq!(read(&epub), Err(FormatError::ArchiveLimitsExceeded));
}

#[test]
fn package_with_a_huge_manifest_is_refused() {
    let items =
        r#"<item id="x" href="x.xhtml" media-type="application/xhtml+xml"/>"#.repeat(10_001);
    let epub = Epub::valid().opf("</manifest>", &format!("{items}</manifest>"));
    assert_eq!(read(&epub), Err(FormatError::ArchiveLimitsExceeded));
}
