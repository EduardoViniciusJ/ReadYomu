//! Importing real files into a real library, in a temporary data folder.

#[path = "../../crates/formats/tests/common/mod.rs"]
mod fixtures;
#[path = "../../crates/formats/tests/sample_pdf/mod.rs"]
mod sample_pdf;

use std::{
    fs,
    path::{Path, PathBuf},
};

use fixtures::{Epub, PNG, chapter};
use readyomu_domain::BookFormat;
use readyomu_lib::{
    import::{Imported, clean_leftovers, import_file, library_dir, validate_paths},
    store::{Annotations, Segment, Store, TocEntry},
};

struct Setup {
    store: Store,
    library: PathBuf,
    sources: PathBuf,
}

/// Empty data folder of one test, inside `target/`. Never the user's folder.
fn setup(test: &str) -> Setup {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("import-{test}"));
    let _ = fs::remove_dir_all(&dir);
    let sources = dir.join("user files");
    fs::create_dir_all(&sources).unwrap();
    let data = dir.join("data");
    Setup {
        store: Store::open(&data).unwrap(),
        library: library_dir(&data),
        sources,
    }
}

impl Setup {
    fn source(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.sources.join(name);
        fs::write(&path, bytes).unwrap();
        path
    }

    fn import(&self, path: &Path) -> Result<Imported, &'static str> {
        let readers = readyomu_formats::readers(&sample_pdf::pdfium_dir());
        import_file(&self.store, &self.library, &readers, path).map_err(|error| error.code())
    }

    /// Names inside `library/`, sorted.
    fn library_entries(&self) -> Vec<String> {
        let Ok(entries) = fs::read_dir(&self.library) else {
            return Vec::new();
        };
        let mut names: Vec<_> = entries
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }
}

#[test]
fn epub_import_saves_original_cover_metadata_toc_and_text() {
    let setup = setup("epub");
    let bytes = Epub::valid().bytes();
    let path = setup.source("Dom Casmurro.epub", &bytes);

    let Ok(Imported::New(id)) = setup.import(&path) else {
        panic!("EPUB is imported as a new book");
    };

    let book = setup.store.library.book(&id).unwrap();
    assert_eq!(book.format, BookFormat::Epub);
    assert_eq!(book.title, "Dom Casmurro");
    assert_eq!(book.author.as_deref(), Some("Machado de Assis"));
    assert_eq!(book.language.as_deref(), Some("pt-BR"));
    assert!(book.has_cover);
    assert_eq!(book.file_hash.len(), 64);

    let folder = setup.library.join(&id);
    assert_eq!(fs::read(folder.join("original.epub")).unwrap(), bytes);
    assert_eq!(fs::read(folder.join("cover.png")).unwrap(), PNG);
    // The user's file is only read.
    assert_eq!(fs::read(&path).unwrap(), bytes);

    let content = &setup.store.content;
    assert_eq!(content.extractor_version(&id).unwrap(), Some(1));
    let segments = content.segments(&id).unwrap();
    assert_eq!(segments.len(), 2);
    assert_eq!(
        segments[1],
        Segment {
            href: Some("OEBPS/Text/ch2.xhtml".into()),
            text: "Do livro.".into(),
            needs_ocr: false,
        }
    );
    let toc = content.toc(&id).unwrap();
    assert_eq!(
        toc[2],
        TocEntry {
            depth: 0,
            title: "Do livro".into(),
            segment: 1,
            fragment: None,
        }
    );
    assert_eq!(setup.library_entries(), [id]);
}

#[test]
fn pdf_import_saves_pages_cover_toc_and_page_count() {
    let setup = setup("pdf");
    let bytes = sample_pdf::Pdf::with_text().bytes();
    let path = setup.source("dom.pdf", &bytes);

    let Ok(Imported::New(id)) = setup.import(&path) else {
        panic!("PDF is imported as a new book");
    };

    let book = setup.store.library.book(&id).unwrap();
    assert_eq!(book.format, BookFormat::Pdf);
    assert_eq!(book.title, "Dom Casmurro");
    assert_eq!(book.page_count, Some(2));
    assert!(!book.needs_ocr);
    assert!(book.has_cover);
    let folder = setup.library.join(&id);
    assert_eq!(fs::read(folder.join("original.pdf")).unwrap(), bytes);
    assert!(folder.join("cover.png").is_file());
    assert_eq!(fs::read(&path).unwrap(), bytes);
    let segments = setup.store.content.segments(&id).unwrap();
    assert_eq!(segments.len(), 2);
    assert!(segments[1].text.contains("Do livro."));
    assert_eq!(setup.store.content.toc(&id).unwrap().len(), 3);
}

#[test]
fn scanned_pdf_is_imported_and_marked_for_ocr() {
    use sample_pdf::{Page, Pdf};
    let setup = setup("pdf_scanned");
    let bytes = Pdf::pages(vec![Page::Text(vec!["Texto."]), Page::Scanned]).bytes();

    let id = setup.import(&setup.source("scan.pdf", &bytes)).unwrap();

    let book = setup.store.library.book(id.book_id()).unwrap();
    assert!(book.needs_ocr);
    assert_eq!(book.title, "scan");
    let segments = setup.store.content.segments(id.book_id()).unwrap();
    let marked: Vec<bool> = segments.iter().map(|s| s.needs_ocr).collect();
    assert_eq!(marked, [false, true]);
}

#[test]
fn pdf_with_a_password_or_broken_is_refused() {
    let setup = setup("pdf_refused");
    let locked = sample_pdf::Pdf {
        password: true,
        ..sample_pdf::Pdf::with_text()
    };
    let cases = [
        ("locked.pdf", locked.bytes(), "password_protected"),
        ("broken.pdf", b"%PDF-1.7 broken".to_vec(), "invalid_book"),
    ];
    for (name, bytes, code) in cases {
        let path = setup.source(name, &bytes);
        assert_eq!(setup.import(&path), Err(code), "{name}");
        assert_eq!(fs::read(&path).unwrap(), bytes, "{name} was changed");
    }
    assert!(setup.store.library.books().unwrap().is_empty());
    assert!(setup.library_entries().is_empty());
}

#[test]
fn txt_in_utf16_takes_its_title_from_the_file_name() {
    let setup = setup("txt");
    let text = "Notas <script>x()</script> de aula";
    let bytes: Vec<u8> = [0xFEFF_u16]
        .into_iter()
        .chain(text.encode_utf16())
        .flat_map(u16::to_le_bytes)
        .collect();
    let path = setup.source("Notas de aula.txt", &bytes);

    let id = setup.import(&path).unwrap().book_id().to_owned();

    let book = setup.store.library.book(&id).unwrap();
    assert_eq!(book.format, BookFormat::Txt);
    assert_eq!(book.title, "Notas de aula");
    assert_eq!(book.author, None);
    assert!(!book.has_cover);
    let original = setup.library.join(&id).join("original.txt");
    assert_eq!(fs::read(original).unwrap(), bytes);
    assert_eq!(setup.store.content.segments(&id).unwrap()[0].text, text);
}

#[test]
fn same_file_twice_is_one_book() {
    let setup = setup("twice");
    let bytes = Epub::valid().bytes();
    let first = setup.import(&setup.source("a.epub", &bytes)).unwrap();
    let second = setup
        .import(&setup.source("copy of a.epub", &bytes))
        .unwrap();

    assert_eq!(second, Imported::AlreadyThere(first.book_id().into()));
    assert_eq!(setup.store.library.books().unwrap().len(), 1);
    assert_eq!(setup.library_entries(), [first.book_id()]);
}

#[test]
fn removed_book_comes_back_with_its_id_and_files() {
    let setup = setup("restored");
    let path = setup.source("a.epub", &Epub::valid().bytes());
    let id = setup.import(&path).unwrap().book_id().to_owned();
    setup.store.remove_book(&id, Annotations::Keep).unwrap();
    fs::remove_dir_all(setup.library.join(&id)).unwrap();

    assert_eq!(setup.import(&path), Ok(Imported::Restored(id.clone())));

    assert!(!setup.store.library.book(&id).unwrap().removed);
    assert!(setup.library.join(&id).join("original.epub").is_file());
    assert_eq!(setup.store.content.segments(&id).unwrap().len(), 2);
}

#[test]
fn already_there_book_gets_back_a_lost_file() {
    let setup = setup("lost_file");
    let path = setup.source("a.epub", &Epub::valid().bytes());
    let id = setup.import(&path).unwrap().book_id().to_owned();
    fs::remove_dir_all(setup.library.join(&id)).unwrap();

    assert_eq!(setup.import(&path), Ok(Imported::AlreadyThere(id.clone())));
    assert!(setup.library.join(&id).join("original.epub").is_file());
}

#[test]
fn hostile_files_are_refused_and_leave_nothing_behind() {
    let setup = setup("hostile");
    let bomb = Epub::valid().file("OEBPS/bomb.bin", vec![0_u8; 8 * 1024 * 1024]);
    let cases = [
        ("bomb.epub", bomb.bytes(), "archive_limits_exceeded"),
        (
            "escape.epub",
            Epub::valid().file("../evil.xhtml", "x").bytes(),
            "unsafe_entry_name",
        ),
        (
            "drm.epub",
            Epub::valid().file("META-INF/rights.xml", "<r/>").bytes(),
            "drm_protected",
        ),
        ("fake.epub", b"not a zip".to_vec(), "invalid_book"),
    ];
    for (name, bytes, code) in cases {
        let path = setup.source(name, &bytes);
        assert_eq!(setup.import(&path), Err(code), "{name}");
        assert_eq!(fs::read(&path).unwrap(), bytes, "{name} was changed");
    }
    assert!(setup.store.library.books().unwrap().is_empty());
    assert_eq!(setup.library_entries(), Vec::<String>::new());
}

#[test]
fn book_with_script_is_imported_unchanged() {
    let setup = setup("script");
    let epub = Epub::valid().file(
        "OEBPS/Text/ch2.xhtml",
        chapter("<p>a</p><script>alert(1)</script><p>b</p>"),
    );
    let bytes = epub.bytes();
    let id = setup
        .import(&setup.source("s.epub", &bytes))
        .unwrap()
        .book_id()
        .to_owned();
    // The cleaning happens when the book is shown (T17), never on the file.
    let original = setup.library.join(&id).join("original.epub");
    assert_eq!(fs::read(original).unwrap(), bytes);
    assert_eq!(setup.store.content.segments(&id).unwrap()[1].text, "ab");
}

#[test]
fn missing_and_unknown_files_are_reported() {
    let setup = setup("missing");
    let missing = setup.sources.join("nowhere.epub");
    assert_eq!(setup.import(&missing), Err("file_unreadable"));
    let mobi = setup.source("book.mobi", b"BOOKMOBI");
    assert_eq!(setup.import(&mobi), Err("unsupported_format"));
    let folder = setup.sources.join("folder.epub");
    fs::create_dir_all(&folder).unwrap();
    assert_eq!(setup.import(&folder), Err("file_unreadable"));
}

#[test]
fn leftovers_of_an_interrupted_import_are_cleaned() {
    let setup = setup("leftovers");
    let id = setup
        .import(&setup.source("a.txt", b"texto"))
        .unwrap()
        .book_id()
        .to_owned();
    let leftover = setup.library.join(".import-0123");
    fs::create_dir_all(&leftover).unwrap();
    fs::write(leftover.join("original.epub"), "half").unwrap();

    clean_leftovers(&setup.library);

    assert_eq!(setup.library_entries(), [id]);
}

#[test]
fn paths_from_the_interface_are_validated() {
    let absolute = if cfg!(windows) {
        "C:\\Livros\\Dom Casmurro.EPUB"
    } else {
        "/home/u/Livros/Dom Casmurro.EPUB"
    };
    let txt = absolute.replace("Dom Casmurro.EPUB", "notas.txt");
    let pdf = absolute.replace(".EPUB", ".pdf");
    let ok = validate_paths(&[absolute.into(), txt.clone(), pdf.clone()]);
    let expected = [absolute, &txt, &pdf].map(PathBuf::from).to_vec();
    assert_eq!(ok, Ok(expected));

    let refused = |paths: Vec<String>| validate_paths(&paths).unwrap_err();
    assert_eq!(refused(vec![]), "invalid_path");
    assert_eq!(refused(vec!["livro.epub".into()]), "invalid_path");
    assert_eq!(refused(vec!["../livro.epub".into()]), "invalid_path");
    assert_eq!(refused(vec![format!("{absolute}\0")]), "invalid_path");
    let long = format!("{}{}.txt", absolute, "a".repeat(5_000));
    assert_eq!(refused(vec![long]), "invalid_path");
    let mobi = absolute.replace(".EPUB", ".mobi");
    assert_eq!(refused(vec![mobi]), "unsupported_format");
    let no_extension = absolute.replace(".EPUB", "");
    assert_eq!(refused(vec![no_extension]), "unsupported_format");
    let many = vec![txt; readyomu_lib::import::MAX_FILES_PER_CALL + 1];
    assert_eq!(refused(many), "too_many_files");
}
