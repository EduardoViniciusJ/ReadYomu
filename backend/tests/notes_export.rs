//! The highlights and notes of a book as a Markdown file.

#[path = "../../crates/formats/tests/common/mod.rs"]
mod fixtures;

use std::{fs, path::Path};

use readyomu_domain::{
    BookFormat, BookLink, HighlightAnchor, HighlightColor, LinkTarget, Location, NoteAnchor,
    PagePart, Rect, UiLanguage,
};
use readyomu_lib::import::{library_dir, original_path};
use readyomu_lib::notes_export::export;
use readyomu_lib::store::{
    Added, Annotations, NewBook, NotePoint, Passage, Segment, Store, TocEntry, new_id,
};

/// An empty data folder inside `target/`. Never the user's folder.
fn store(test: &str) -> Store {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("notes-export-{test}"));
    let _ = fs::remove_dir_all(&dir);
    Store::open(&dir).unwrap()
}

fn add_book(store: &Store, format: BookFormat, title: &str, author: Option<&str>) -> String {
    let book = NewBook {
        id: new_id(),
        file_hash: format!("hash of {title}"),
        format,
        title: title.into(),
        author: author.map(Into::into),
        language: None,
        page_count: (format == BookFormat::Pdf).then_some(9),
        has_cover: false,
        needs_ocr: false,
    };
    assert_eq!(store.library.add_book(&book).unwrap(), Added::New);
    book.id
}

/// The length of each segment, and the table of contents.
fn save_text(store: &Store, book_id: &str, lengths: &[usize], toc: &[(u32, &str)]) {
    let segment = |length: &usize| Segment {
        text: "a".repeat(*length),
        ..Segment::default()
    };
    let segments: Vec<Segment> = lengths.iter().map(segment).collect();
    let entry = |(segment, title): &(u32, &str)| TocEntry {
        depth: 0,
        title: (*title).into(),
        segment: *segment,
        fragment: None,
    };
    let toc: Vec<TocEntry> = toc.iter().map(entry).collect();
    store.content.save(book_id, 1, &segments, &toc).unwrap();
}

fn at(segment: u32, offset: u32) -> Location {
    Location { segment, offset }
}

fn text_anchor() -> HighlightAnchor {
    HighlightAnchor::Epub {
        cfi: "epubcfi(/6/4!/4/2,/1:0,/1:9)".into(),
    }
}

fn highlight(
    store: &Store,
    book_id: &str,
    passage: (Location, HighlightAnchor, &str),
    color: HighlightColor,
    note: Option<&str>,
) -> String {
    let (location, anchor, quote) = passage;
    let passage = Passage {
        location,
        anchor,
        quote: quote.into(),
        prefix: String::new(),
        suffix: String::new(),
    };
    store
        .library
        .add_highlight(book_id, &passage, color, note)
        .unwrap()
}

fn note(store: &Store, book_id: &str, location: Option<Location>, body: &str) {
    let anchor = NoteAnchor::Text {
        cfi: "epubcfi(/6/4!/4/2/1:0)".into(),
    };
    let point = location.map(|location| NotePoint { location, anchor });
    store
        .library
        .add_note(book_id, point.as_ref(), body)
        .unwrap();
}

fn lines(lines: &[&str]) -> String {
    lines.join("\n")
}

/// A book with a note of the whole book, a highlight with a note and a note in a chapter,
/// saved out of order.
fn sample_book(store: &Store) -> String {
    let book = add_book(
        store,
        BookFormat::Epub,
        "Dom *Casmurro*",
        Some("Machado de Assis"),
    );
    save_text(
        store,
        &book,
        &[3000, 100],
        &[(0, "Capítulo 1"), (1, "Capítulo 2")],
    );
    note(store, &book, Some(at(1, 0)), "Fim");
    let passage = (at(0, 1600), text_anchor(), "Uma frase");
    highlight(
        store,
        &book,
        passage,
        HighlightColor::Yellow,
        Some("Bonita"),
    );
    note(store, &book, None, "Ler de novo");
    book
}

/// The link that ends the place line of an item.
fn link(label: &str, book: &str, target: LinkTarget) -> String {
    let link = BookLink {
        book: book.into(),
        target,
    };
    format!("[{label}]({})", link.url())
}

/// The links of the highlights and of the notes of a book, in the order of the store.
fn links(store: &Store, label: &str, book: &str) -> (Vec<String>, Vec<String>) {
    let highlights = store.library.highlights(book).unwrap();
    let highlights = highlights
        .into_iter()
        .map(|item| link(label, book, LinkTarget::Highlight(item.id)));
    let notes = store.library.notes(book).unwrap().into_iter();
    let notes = notes.map(|item| link(label, book, LinkTarget::Note(item.id)));
    (highlights.collect(), notes.collect())
}

/// The link of the note whose text is `body`.
fn note_link(store: &Store, label: &str, book: &str, body: &str) -> String {
    let notes = store.library.notes(book).unwrap();
    let note = notes.into_iter().find(|note| note.body == body).unwrap();
    link(label, book, LinkTarget::Note(note.id))
}

#[test]
fn the_markdown_has_title_author_and_each_item_in_book_order() {
    let store = store("order");
    let book = sample_book(&store);
    let exported = export(&store, &book, UiLanguage::PtBr).unwrap();
    let open = "Abrir no ReadYomu";
    let (highlights, _) = links(&store, open, &book);
    let highlight = format!("*Capítulo 1 · ≈ p. 2 · amarelo · {}*", highlights[0]);
    let whole = format!(
        "*Livro inteiro · {}*",
        note_link(&store, open, &book, "Ler de novo")
    );
    let end = format!(
        "*Capítulo 2 · ≈ p. 3 · {}*",
        note_link(&store, open, &book, "Fim")
    );
    let expected = lines(&[
        "# Dom \\*Casmurro\\*",
        "",
        "Machado de Assis",
        "",
        "---",
        "",
        "**Nota:** Ler de novo",
        "",
        &whole,
        "",
        "---",
        "",
        "> Uma frase",
        "",
        "**Nota:** Bonita",
        "",
        &highlight,
        "",
        "---",
        "",
        "**Nota:** Fim",
        "",
        &end,
        "",
    ]);
    assert_eq!(exported.markdown, expected);
}

#[test]
fn the_labels_follow_the_language_of_the_app() {
    let store = store("english");
    let book = sample_book(&store);
    let markdown = export(&store, &book, UiLanguage::En).unwrap().markdown;
    let open = "Open in ReadYomu";
    let (highlights, _) = links(&store, open, &book);
    let whole = note_link(&store, open, &book, "Ler de novo");
    for line in [
        "**Note:** Ler de novo",
        &format!("*Whole book · {whole}*"),
        "**Note:** Bonita",
        &format!("*Capítulo 1 · ≈ p. 2 · yellow · {}*", highlights[0]),
    ] {
        assert!(
            markdown.contains(&format!("\n{line}\n")),
            "{line}\n{markdown}"
        );
    }
    assert!(!markdown.contains("Nota:"), "{markdown}");
}

/// One highlight of each color, in the order of the menu.
fn five_colors(store: &Store) -> String {
    let book = add_book(store, BookFormat::Epub, "Cores", None);
    let colors = [
        HighlightColor::Yellow,
        HighlightColor::Green,
        HighlightColor::Blue,
        HighlightColor::Pink,
        HighlightColor::Orange,
    ];
    for (offset, color) in (0..).zip(colors) {
        let passage = (at(0, offset), text_anchor(), "Frase");
        highlight(store, &book, passage, color, None);
    }
    book
}

/// The line under each highlight, without the link back to the app.
fn color_lines(store: &Store, book: &str, language: UiLanguage) -> Vec<String> {
    let markdown = export(store, book, language).unwrap().markdown;
    let lines = markdown.lines().filter(|line| line.starts_with('*'));
    let about = |line: &str| line.rsplit_once(" · [").unwrap().0.to_owned() + "*";
    lines.map(about).collect()
}

#[test]
fn a_named_color_goes_by_its_name_in_both_languages() {
    let store = store("color-names");
    let book = five_colors(&store);
    let library = &store.library;
    for (color, name) in [
        (HighlightColor::Yellow, "Definição"),
        (HighlightColor::Pink, "Personagem"),
    ] {
        library.set_color_name(color, Some(name)).unwrap();
    }
    let lines = |language| color_lines(&store, &book, language).join(" ");
    assert_eq!(
        lines(UiLanguage::PtBr),
        "*Definição* *verde* *azul* *Personagem* *laranja*"
    );
    assert_eq!(
        lines(UiLanguage::En),
        "*Definição* *green* *blue* *Personagem* *orange*"
    );
    // Without the name, the color again.
    library
        .set_color_name(HighlightColor::Yellow, None)
        .unwrap();
    assert!(lines(UiLanguage::PtBr).starts_with("*amarelo* *verde*"));
}

#[test]
fn the_name_of_a_color_never_becomes_formatting() {
    let store = store("color-names-escape");
    let book = five_colors(&store);
    let name = Some("**a** _b_ [c](d) <i>");
    let library = &store.library;
    library
        .set_color_name(HighlightColor::Yellow, name)
        .unwrap();
    assert_eq!(
        color_lines(&store, &book, UiLanguage::PtBr)[0],
        r"*\*\*a\*\* \_b\_ \[c\](d) \<i\>*"
    );
}

#[test]
fn a_pdf_page_is_exact_and_a_lost_highlight_says_so() {
    let store = store("pdf");
    let book = add_book(&store, BookFormat::Pdf, "Manual", None);
    let rects = vec![Rect {
        x: 0.1,
        y: 0.5,
        w: 0.5,
        h: 0.02,
    }];
    let part = PagePart {
        page: 5,
        start: 0,
        end: 6,
        rects,
    };
    let anchor = HighlightAnchor::Pdf { parts: vec![part] };
    let passage = (at(5, 10), anchor, "Página");
    let id = highlight(&store, &book, passage, HighlightColor::Pink, None);
    store.library.mark_highlight_orphan(&id).unwrap();

    let markdown = export(&store, &book, UiLanguage::PtBr).unwrap().markdown;
    let target = LinkTarget::Highlight(id.clone());
    let open = link("Abrir no ReadYomu", &book, target.clone());
    let place = format!("*p. 6 · rosa · texto não encontrado no livro · {open}*");
    let item = lines(&["> Página", "", &place, ""]);
    assert!(markdown.ends_with(&item), "{markdown}");
    let english = export(&store, &book, UiLanguage::En).unwrap().markdown;
    let open = link("Open in ReadYomu", &book, target);
    let place = format!("*p. 6 · pink · text not found in the book · {open}*\n");
    assert!(english.ends_with(&place), "{english}");
}

#[test]
fn markdown_characters_are_escaped() {
    let store = store("escape");
    let book = add_book(
        &store,
        BookFormat::Epub,
        "O *livro* #1\nsegunda linha",
        Some("<Autor>"),
    );
    let quote = "  # Título\n- item\n\n1. um <b>x</b> a|b ~s~ &amp; `c` [l](u) _i_ \\ fim  ";
    let note = "linha 1\nlinha 2\n\n\n+ outra\n12) doze\n===";
    let passage = (at(0, 0), text_anchor(), quote);
    highlight(&store, &book, passage, HighlightColor::Blue, Some(note));

    let markdown = export(&store, &book, UiLanguage::PtBr).unwrap().markdown;
    let (highlights, _) = links(&store, "Abrir no ReadYomu", &book);
    let place = format!("*azul · {}*", highlights[0]);
    let expected = lines(&[
        "# O \\*livro\\* \\#1 segunda linha",
        "",
        "\\<Autor\\>",
        "",
        "---",
        "",
        "> \\# Título",
        "> \\- item",
        ">",
        "> 1\\. um \\<b\\>x\\</b\\> a\\|b \\~s\\~ \\&amp; \\`c\\` \\[l\\](u) \\_i\\_ \\\\ fim",
        "",
        "**Nota:** linha 1\\",
        "linha 2",
        "",
        "\\+ outra\\",
        "12\\) doze\\",
        "\\===",
        "",
        &place,
        "",
    ]);
    assert_eq!(markdown, expected);
}

#[test]
fn a_book_without_notes_says_so() {
    let store = store("empty");
    let book = add_book(&store, BookFormat::Txt, "Livro", None);
    let exported = export(&store, &book, UiLanguage::PtBr).unwrap();
    assert_eq!(exported.markdown, "# Livro\n\n*Nenhum destaque ou nota.*\n");
    let english = export(&store, &book, UiLanguage::En).unwrap();
    assert_eq!(english.markdown, "# Livro\n\n*No highlights or notes.*\n");
}

#[test]
fn a_removed_book_cannot_be_exported() {
    let store = store("removed");
    let book = sample_book(&store);
    store.remove_book(&book, Annotations::Keep).unwrap();
    let refused = export(&store, &book, UiLanguage::PtBr).map(|done| done.markdown);
    assert_eq!(refused, Err("not_found"));
    let invalid = export(&store, "../readyomu.db", UiLanguage::PtBr).map(|done| done.markdown);
    assert_eq!(invalid, Err("invalid_book_id"));
}

#[test]
fn the_file_name_comes_from_the_title() {
    let store = store("file-name");
    for (title, expected) in [
        ("Dom Casmurro", "Dom Casmurro - notas.md"),
        ("Dom: \"Casmurro\"? <1/2>\\*|", "Dom Casmurro 12 - notas.md"),
        ("  Fim...  ", "Fim - notas.md"),
        ("???", "notas.md"),
        ("CON", "CON - notas.md"),
    ] {
        let book = add_book(&store, BookFormat::Epub, title, None);
        let exported = export(&store, &book, UiLanguage::PtBr).unwrap();
        assert_eq!(exported.file_name, expected, "{title:?}");
    }
    let long = add_book(&store, BookFormat::Epub, &"é".repeat(300), None);
    let name = export(&store, &long, UiLanguage::En).unwrap().file_name;
    assert_eq!(name, format!("{} - notes.md", "é".repeat(100)));
}

/// The data folder `store(test)` opens.
fn data_dir(test: &str) -> std::path::PathBuf {
    Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("notes-export-{test}"))
}

/// A book of two chapters, `abcd😀 ef` and `Do livro.`, whose file is in the library of
/// `test`. `page_list` is added to its navigation document.
fn book_with_file(store: &Store, test: &str, page_list: &str) -> String {
    let body = r#"<p>ab<span id="p10"/>cd😀<span id="p11"/> ef</p>"#;
    let nav = fixtures::NAV.replace("</body>", &format!("{page_list}</body>"));
    let epub = fixtures::Epub::valid()
        .file("OEBPS/nav.xhtml", nav)
        .file("OEBPS/Text/chapter 1.xhtml", fixtures::chapter(body));
    let book = add_book(store, BookFormat::Epub, "Com páginas", None);
    save_text(
        store,
        &book,
        &[9, 9],
        &[(0, "Capítulo 1"), (1, "Capítulo 2")],
    );
    let path = original_path(&library_dir(&data_dir(test)), &book, BookFormat::Epub);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, epub.bytes()).unwrap();
    book
}

const PAGE_LIST: &str = r##"<nav epub:type="page-list"><ol>
    <li><a href="Text/chapter%201.xhtml#p10">10</a></li>
    <li><a href="Text/chapter%201.xhtml#p11">11</a></li>
    <li><a href="Text/ch2.xhtml">xii</a></li>
  </ol></nav>"##;

#[test]
fn the_pages_of_the_publisher_replace_the_estimate_when_the_book_has_them() {
    let store = store("publisher");
    let book = book_with_file(&store, "publisher", PAGE_LIST);
    let yellow = HighlightColor::Yellow;
    highlight(
        &store,
        &book,
        (at(0, 1), text_anchor(), "antes"),
        yellow,
        None,
    );
    highlight(
        &store,
        &book,
        (at(0, 8), text_anchor(), "no meio"),
        yellow,
        None,
    );
    note(&store, &book, Some(at(1, 3)), "Fim");

    let markdown = export(&store, &book, UiLanguage::PtBr).unwrap().markdown;
    // Before the first printed page the book says nothing: the estimate stays.
    assert!(
        markdown.contains("*Capítulo 1 · ≈ p. 1 · amarelo · [Abrir no ReadYomu](readyomu://open/"),
        "{markdown}"
    );
    assert!(
        markdown.contains("*Capítulo 1 · p. 11 · amarelo · [Abrir no ReadYomu](readyomu://open/"),
        "{markdown}"
    );
    assert!(
        markdown.contains("*Capítulo 2 · p. xii · [Abrir no ReadYomu](readyomu://open/"),
        "{markdown}"
    );
}

#[test]
fn a_book_file_without_pages_keeps_the_estimate() {
    let store = store("no-list");
    let book = book_with_file(&store, "no-list", "");
    note(&store, &book, Some(at(1, 3)), "Fim");

    let markdown = export(&store, &book, UiLanguage::En).unwrap().markdown;
    let open = note_link(&store, "Open in ReadYomu", &book, "Fim");
    let place = format!("*Capítulo 2 · ≈ p. 1 · {open}*\n");
    assert!(markdown.ends_with(&place), "{markdown}");
}
