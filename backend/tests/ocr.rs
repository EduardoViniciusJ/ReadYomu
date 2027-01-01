//! Reading the scanned pages of a book: what is read, saved, kept and left alone.

mod common;
#[path = "../../crates/formats/tests/sample_pdf/mod.rs"]
mod sample_pdf;

use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering::SeqCst},
};

use common::ocr::{FakeOcr, NumberedPages, UndrawablePage, sentence};
use readyomu_domain::{
    HighlightAnchor, HighlightColor, Location, NoteAnchor, OcrPage, PagePart, PlacedWord, Rect,
};
use readyomu_lib::{
    import::{import_file, library_dir, original_path},
    indexer::sync,
    ocr::{BookReader, Chosen, Count, Ended},
    search_book,
    store::{Annotations, NotePoint, OcrJob, OcrSource, Passage, Store},
};
use sample_pdf::{Page, Pdf};

struct Setup {
    data: PathBuf,
    store: Store,
    engine: FakeOcr,
    book: String,
}

/// Page 1 has text; the pages 0, 2 and 3 are pictures; page 4 is blank.
const SCANNED: [u32; 3] = [0, 2, 3];

fn mixed() -> Pdf {
    Pdf::pages(vec![
        Page::Scanned,
        Page::Text(vec!["Texto que o arquivo tem"]),
        Page::Scanned,
        Page::Scanned,
        Page::Blank,
    ])
}

fn setup(test: &str) -> Setup {
    setup_with(test, &mixed())
}

fn setup_with(test: &str, pdf: &Pdf) -> Setup {
    let dir = common::data_dir(&format!("ocr-{test}"));
    fs::create_dir_all(&dir).unwrap();
    let source = dir.join("livro.pdf");
    fs::write(&source, pdf.bytes()).unwrap();
    let data = dir.join("data");
    let store = Store::open(&data).unwrap();
    let book = import(&store, &data, &source);
    Setup {
        data,
        store,
        engine: FakeOcr::with(&["en-US", "pt-BR"]),
        book,
    }
}

fn import(store: &Store, data: &Path, source: &Path) -> String {
    let readers = readyomu_formats::readers(&sample_pdf::pdfium_dir());
    let imported = import_file(store, &library_dir(data), &readers, source);
    imported.expect("imported").book_id().to_owned()
}

impl Setup {
    fn with_reader<T>(&self, use_reader: impl FnOnce(&BookReader) -> T) -> T {
        use_reader(&BookReader {
            store: &self.store,
            library: &library_dir(&self.data),
            engine: &self.engine,
            scans: &NumberedPages,
        })
    }

    fn read_in(&self, language: &str) -> (Result<Ended, &'static str>, Vec<Count>) {
        let mut counts = Vec::new();
        let ended = self.with_reader(|reader| {
            let stop = AtomicBool::new(false);
            reader.read(&self.book, language, &stop, &mut |count| counts.push(count))
        });
        (ended, counts)
    }

    fn language(&self) -> Chosen {
        self.with_reader(|reader| reader.language(&self.book, &AtomicBool::new(false)))
            .unwrap()
    }

    fn pending(&self, language: &str) -> Vec<u32> {
        self.with_reader(|reader| reader.pending(&self.book, language))
            .unwrap()
    }

    fn texts(&self) -> Vec<String> {
        let segments = self.store.content.segments(&self.book).unwrap();
        segments.into_iter().map(|segment| segment.text).collect()
    }

    /// The pages the engine read since the last time.
    fn pages_read(&self) -> Vec<u32> {
        let calls = self.engine.take_calls();
        calls.into_iter().map(|(page, _)| page).collect()
    }

    fn hits(&self, query: &str) -> Vec<u32> {
        let page = search_book(&self.store, &self.book, query, None).unwrap();
        page.hits.iter().map(|hit| hit.locator.segment).collect()
    }
}

const fn count(done: u32, failed: u32) -> Count {
    Count {
        done,
        total: 3,
        failed,
    }
}

// --- Reading ---

#[test]
fn only_the_scanned_pages_are_read_and_their_text_is_found() {
    let setup = setup("read");
    assert_eq!(setup.pending("pt-BR"), SCANNED);
    assert!(setup.hits("chamada três").is_empty());

    let (ended, counts) = setup.read_in("pt-BR");
    assert_eq!(ended, Ok(Ended::Finished));
    assert_eq!(counts, [count(1, 0), count(2, 0), count(3, 0)]);
    assert_eq!(setup.pages_read(), SCANNED);

    let texts = setup.texts();
    assert_eq!(texts[0], sentence(0, "pt-BR"));
    assert_eq!(texts[1].trim(), "Texto que o arquivo tem");
    assert_eq!(texts[4], "");
    assert_eq!(setup.hits("chamada três"), [3]);
    let page = setup.store.ocr.page(&setup.book, 3).unwrap().unwrap();
    assert_eq!(page.text(), sentence(3, "pt-BR"));
    assert_eq!(setup.store.ocr.page(&setup.book, 1).unwrap(), None);

    assert!(setup.pending("pt-BR").is_empty());
    assert_eq!(setup.read_in("pt-BR").0, Ok(Ended::Finished));
    assert!(setup.pages_read().is_empty(), "nothing is read twice");
}

#[test]
fn the_file_of_the_book_never_changes() {
    let setup = setup("intact");
    let book = setup.store.library.book(&setup.book).unwrap();
    let path = original_path(&library_dir(&setup.data), &setup.book, book.format);
    let before = fs::read(&path).unwrap();
    setup.read_in("pt-BR").0.unwrap();
    assert_eq!(setup.pages_read(), SCANNED);
    assert_eq!(fs::read(&path).unwrap(), before);
}

#[test]
fn stopping_keeps_the_pages_read_and_it_goes_on_from_the_next() {
    let setup = setup("stop");
    let stop = AtomicBool::new(false);
    let ended = setup.with_reader(|reader| {
        reader.read(&setup.book, "pt-BR", &stop, &mut |_| {
            stop.store(true, SeqCst)
        })
    });
    assert_eq!(ended, Ok(Ended::Stopped));
    assert_eq!(setup.pages_read(), [0]);
    assert_eq!(setup.hits("chamada zero"), [0]);

    // The app closed and opened again.
    let Setup {
        data,
        engine,
        book,
        store,
    } = setup;
    drop(store);
    let store = Store::open(&data).unwrap();
    let setup = Setup {
        data,
        engine,
        book,
        store,
    };
    assert_eq!(setup.pending("pt-BR"), [2, 3]);
    assert_eq!(setup.read_in("pt-BR").1, [count(2, 0), count(3, 0)]);
    assert_eq!(setup.pages_read(), [2, 3]);
}

#[test]
fn a_page_that_fails_does_not_end_the_book_and_can_be_tried_again() {
    let setup = setup("broken");
    setup.engine.break_pages(&[2]);
    let (ended, counts) = setup.read_in("pt-BR");
    assert_eq!(ended, Ok(Ended::Finished));
    assert_eq!(counts.last(), Some(&count(2, 1)));
    assert_eq!(setup.hits("chamada três"), [3]);

    setup.engine.break_pages(&[]);
    assert_eq!(setup.pending("pt-BR"), [2]);
    assert_eq!(setup.read_in("pt-BR").1.last(), Some(&count(3, 0)));
    assert_eq!(setup.hits("chamada dois"), [2]);
}

#[test]
fn a_page_that_cannot_be_drawn_does_not_end_the_book() {
    let setup = setup("undrawable");
    let mut last = Count::default();
    let reader = BookReader {
        store: &setup.store,
        library: &library_dir(&setup.data),
        engine: &setup.engine,
        scans: &UndrawablePage(2),
    };
    let stop = AtomicBool::new(false);
    let ended = reader.read(&setup.book, "pt-BR", &stop, &mut |count| last = count);
    assert_eq!((ended, last), (Ok(Ended::Finished), count(2, 1)));
    assert_eq!(setup.pages_read(), [0, 3]);
    assert_eq!(setup.pending("pt-BR"), [2]);
}

/// A photo: it was read, so it does not come back to the queue.
#[test]
fn a_page_with_no_text_is_read_only_once() {
    let setup = setup("photo");
    setup.engine.say("o 0 o");
    assert_eq!(setup.read_in("pt-BR").0, Ok(Ended::Finished));
    assert!(!setup.pages_read().is_empty());
    assert!(setup.pending("pt-BR").is_empty());
    assert!(setup.hits("o 0").is_empty());
}

#[test]
fn a_book_removed_in_the_middle_leaves_nothing_behind() {
    let setup = setup("removed");
    let stop = AtomicBool::new(false);
    let ended = setup.with_reader(|reader| {
        reader.read(&setup.book, "pt-BR", &stop, &mut |_| {
            setup
                .store
                .remove_book(&setup.book, Annotations::Delete)
                .unwrap();
        })
    });
    assert_eq!(ended, Err("not_found"));
    assert_eq!(setup.pages_read(), [0]);
    assert!(setup.store.ocr.sources(&setup.book).unwrap().is_empty());
    assert_eq!(setup.store.content.segment(&setup.book, 0).unwrap(), None);
}

/// The index is as old as the text it was made from.
#[test]
fn the_search_in_every_book_finds_the_pages_read() {
    let setup = setup("index");
    assert_eq!(sync(&setup.store).unwrap(), 1);
    let found = || {
        let query = "chamada três";
        let page = readyomu_lib::library_search::search(&setup.store, query, None);
        let page = serde_json::to_value(page.unwrap()).unwrap();
        page["books"].as_array().unwrap().len()
    };
    assert_eq!(found(), 0);
    setup.read_in("pt-BR").0.unwrap();
    assert_eq!(found(), 1);
    assert_eq!(sync(&setup.store).unwrap(), 1);
    assert_eq!(found(), 1);
}

/// Another book can wake the indexer at any page.
#[test]
fn the_search_in_every_book_finds_each_page_as_soon_as_it_is_read() {
    let setup = setup("index-during");
    assert_eq!(sync(&setup.store).unwrap(), 1);
    let mut found = Vec::new();
    let stop = AtomicBool::new(false);
    let ended = setup.with_reader(|reader| {
        reader.read(&setup.book, "pt-BR", &stop, &mut |count| {
            let query = ["zero", "dois", "três"][count.done as usize - 1];
            let query = format!("chamada {query}");
            let page = readyomu_lib::library_search::search(&setup.store, &query, None);
            found.push(page.unwrap().books.len());
            sync(&setup.store).unwrap();
        })
    });
    assert_eq!(ended, Ok(Ended::Finished));
    assert_eq!(found, [1, 1, 1]);
}

// --- The language ---

#[test]
fn the_text_of_the_book_says_its_language() {
    let line = "Uma noite destas, vindo da cidade para o Engenho Novo, encontrei no trem";
    let pdf = Pdf::pages(vec![Page::Text(vec![line, line, line]), Page::Scanned]);
    let setup = setup_with("language-text", &pdf);
    assert_eq!(setup.language(), Chosen::Ready("pt-BR".into()));
    assert!(setup.pages_read().is_empty());
}

/// The notice of who scanned the book, in another language.
#[test]
fn a_single_page_with_text_does_not_say_the_language() {
    let notice = "This is a digital copy of a book that was preserved for generations on library";
    let mut pages = vec![Page::Text(vec![notice, notice, notice])];
    pages.extend((0..5).map(|_| Page::Scanned));
    let setup = setup_with("language-notice", &Pdf::pages(pages));
    setup.engine.say(&sentence(0, "pt-BR"));
    assert_eq!(setup.language(), Chosen::Ready("pt-BR".into()));
    // What the user says still comes first.
    let library = &setup.store.library;
    library
        .set_book_language_choice(&setup.book, Some("en"))
        .unwrap();
    assert_eq!(setup.language(), Chosen::Ready("en-US".into()));
}

#[test]
fn without_text_a_few_pages_say_the_language() {
    let setup = setup("language-pages");
    setup.engine.say(&sentence(0, "en-US"));
    assert_eq!(setup.language(), Chosen::Ready("en-US".into()));
    let calls = setup.engine.take_calls();
    assert!(!calls.is_empty() && calls.len() <= 6, "{calls:?}");
}

#[test]
fn what_the_user_says_comes_first() {
    let setup = setup("language-choice");
    let choose = |tag| {
        let library = &setup.store.library;
        library
            .set_book_language_choice(&setup.book, Some(tag))
            .unwrap();
        setup.language()
    };
    assert_eq!(choose("en"), Chosen::Ready("en-US".into()));
    assert_eq!(choose("ja"), Chosen::Missing(Some("ja".into())));
    setup.engine.install(&["en-US", "ja"]);
    assert_eq!(setup.language(), Chosen::Ready("ja".into()));
}

/// A book in letters no engine here knows gives no text at all.
#[test]
fn pages_that_cannot_be_read_do_not_say_a_language() {
    let setup = setup("language-unknown");
    setup.engine.say("o 0 ;1 o");
    assert_eq!(setup.language(), Chosen::Missing(None));
}

#[test]
fn without_languages_there_is_no_reading() {
    let setup = setup("language-none");
    setup.engine.install(&[]);
    let language =
        setup.with_reader(|reader| reader.language(&setup.book, &AtomicBool::new(false)));
    assert_eq!(language, Err("ocr_unavailable"));
}

// --- Reading again ---

/// A highlight over two lines of a page that was read, and notes in the book.
fn annotate(setup: &Setup) {
    let library = &setup.store.library;
    let rect = |y| Rect {
        x: 0.1,
        y,
        w: 0.5,
        h: 0.02,
    };
    let passage = Passage {
        location: Location {
            segment: 2,
            offset: 100,
        },
        anchor: HighlightAnchor::Pdf {
            parts: vec![PagePart {
                page: 2,
                start: 14,
                end: 36,
                rects: vec![rect(0.1), rect(0.125)],
            }],
        },
        quote: "diz a página chamada".into(),
        prefix: "Isto é o que ".into(),
        suffix: " dois quando".into(),
    };
    let color = HighlightColor::Green;
    library
        .add_highlight(&setup.book, &passage, color, Some("minha nota"))
        .unwrap();
    let point = NotePoint {
        location: Location {
            segment: 3,
            offset: 400,
        },
        anchor: NoteAnchor::Pdf {
            page: 3,
            y: 0.4,
            x: None,
        },
    };
    library
        .add_note(&setup.book, Some(&point), "nota da página")
        .unwrap();
    library
        .add_note(&setup.book, None, "nota do livro")
        .unwrap();
}

/// Reads the book, annotates it, does `change`, reads it again and compares.
fn assert_annotations_stay(test: &str, change: impl FnOnce(Setup) -> (Setup, &'static str)) {
    let setup = setup(test);
    setup.read_in("pt-BR").0.unwrap();
    assert_eq!(setup.pages_read(), SCANNED);
    annotate(&setup);
    let saved = |setup: &Setup| {
        let library = &setup.store.library;
        (
            library.highlights(&setup.book).unwrap(),
            library.notes(&setup.book).unwrap(),
        )
    };
    let before = saved(&setup);
    assert_eq!((before.0.len(), before.1.len()), (1, 2));

    let (setup, language) = change(setup);
    assert_eq!(setup.pending(language), SCANNED, "every page is read again");
    assert_eq!(setup.read_in(language).0, Ok(Ended::Finished));
    assert_eq!(setup.pages_read(), SCANNED);
    assert_eq!(setup.texts()[2], sentence(2, language));
    // Same place, text, color and dates.
    assert_eq!(saved(&setup), before);
}

#[test]
fn another_language_reads_again_and_keeps_the_annotations() {
    assert_annotations_stay("again-language", |setup| (setup, "en-US"));
}

#[test]
fn another_engine_reads_again_and_keeps_the_annotations() {
    assert_annotations_stay("again-engine", |setup| {
        setup.engine.rename("better");
        (setup, "pt-BR")
    });
}

#[test]
fn without_ocr_db_the_book_is_read_again_and_keeps_the_annotations() {
    assert_annotations_stay("again-lost", |setup| {
        let Setup {
            data,
            engine,
            book,
            store,
        } = setup;
        drop(store);
        assert!(data.join("ocr.db").exists());
        for file in ["ocr.db", "ocr.db-wal", "ocr.db-shm"] {
            let _ = fs::remove_file(data.join(file));
        }
        let store = Store::open(&data).unwrap();
        // Until then, the text is still there to search and to translate.
        let segment = store.content.segment(&book, 2).unwrap().unwrap();
        assert_eq!(segment.text, sentence(2, "pt-BR"));
        (
            Setup {
                data,
                engine,
                book,
                store,
            },
            "pt-BR",
        )
    });
}

/// While it reads again, the pages to come keep the text and the places they had.
#[test]
fn reading_again_never_leaves_a_page_without_text() {
    let setup = setup("again-gap");
    setup.read_in("pt-BR").0.unwrap();
    let stop = AtomicBool::new(false);
    let ended = setup.with_reader(|reader| {
        reader.read(&setup.book, "en-US", &stop, &mut |_| {
            stop.store(true, SeqCst)
        })
    });
    assert_eq!(ended, Ok(Ended::Stopped));
    let texts = setup.texts();
    assert_eq!(texts[0], sentence(0, "en-US"));
    assert_eq!(texts[2], sentence(2, "pt-BR"));
    let page = setup.store.ocr.page(&setup.book, 2).unwrap().unwrap();
    assert_eq!(page.text(), texts[2]);
}

#[test]
fn a_book_that_comes_back_with_its_notes_is_read_again() {
    let setup = setup("comes-back");
    setup.read_in("pt-BR").0.unwrap();
    annotate(&setup);
    let before = setup.store.library.highlights(&setup.book).unwrap();
    setup
        .store
        .remove_book(&setup.book, Annotations::Keep)
        .unwrap();
    assert!(setup.store.ocr.sources(&setup.book).unwrap().is_empty());

    let source = setup.data.with_file_name("livro.pdf");
    assert_eq!(import(&setup.store, &setup.data, &source), setup.book);
    assert_eq!(setup.pending("pt-BR"), SCANNED);
    setup.read_in("pt-BR").0.unwrap();
    assert_eq!(setup.texts()[2], sentence(2, "pt-BR"));
    assert_eq!(setup.store.library.highlights(&setup.book).unwrap(), before);
}

// --- ocr.db ---

#[test]
fn pages_and_wishes_are_saved_by_book() {
    let data = common::data_dir("ocr-store");
    let store = Store::open(&data).unwrap();
    let source = |language: &str| OcrSource {
        engine: "fake".into(),
        language: language.into(),
    };
    let page = |text: &str| OcrPage {
        width: 1700,
        height: 2200,
        angle: -1.25,
        lines: vec![vec![PlacedWord {
            text: text.into(),
            space: false,
            x: 10.5,
            y: 20.25,
            w: 100.0,
            h: 30.0,
        }]],
    };
    let ocr = &store.ocr;
    ocr.save("a", 7, &source("pt-BR"), &page("coração"))
        .unwrap();
    ocr.save("a", 7, &source("en-US"), &page("heart 😀"))
        .unwrap();
    ocr.save("b", 7, &source("pt-BR"), &page("outro")).unwrap();
    let job = |language: &str, stopped| OcrJob {
        language: language.into(),
        stopped,
        choice: stopped.then(|| "pt".into()),
    };
    ocr.set_job("a", &job("pt-BR", true)).unwrap();
    ocr.set_job("a", &job("en-US", false)).unwrap();
    ocr.set_job("b", &job("pt-BR", true)).unwrap();
    drop(store);

    let store = Store::open(&data).unwrap();
    let ocr = &store.ocr;
    assert_eq!(ocr.page("a", 7).unwrap(), Some(page("heart 😀")));
    assert_eq!(ocr.page("a", 8).unwrap(), None);
    assert_eq!(
        ocr.sources("a").unwrap(),
        HashMap::from([(7, source("en-US"))])
    );
    assert_eq!(ocr.job("a").unwrap(), Some(job("en-US", false)));
    assert_eq!(ocr.job("b").unwrap(), Some(job("pt-BR", true)));
    assert_eq!(ocr.waiting().unwrap(), ["a"]);

    ocr.delete("a").unwrap();
    assert_eq!(
        (ocr.page("a", 7).unwrap(), ocr.job("a").unwrap()),
        (None, None)
    );
    assert_eq!(ocr.page("b", 7).unwrap(), Some(page("outro")));
}

/// Not even a file nobody can open keeps the library closed.
#[test]
fn a_damaged_ocr_db_is_made_again_and_the_highlights_stay() {
    let setup = setup("damaged");
    setup.read_in("pt-BR").0.unwrap();
    annotate(&setup);
    let before = setup.store.library.highlights(&setup.book).unwrap();
    let Setup {
        data,
        mut store,
        engine,
        book,
    } = setup;
    let file = data.join("ocr.db");
    for is_folder in [false, true] {
        drop(store);
        for name in ["ocr.db", "ocr.db-wal", "ocr.db-shm"] {
            let _ = fs::remove_file(data.join(name));
        }
        if is_folder {
            fs::create_dir(&file).unwrap();
        } else {
            fs::write(&file, "this is no database".repeat(500)).unwrap();
        }
        store = Store::open(&data).expect("the library opens");
        let setup = Setup {
            data: data.clone(),
            store,
            engine: engine.clone(),
            book: book.clone(),
        };
        engine.take_calls();
        assert_eq!(setup.pending("pt-BR"), SCANNED, "folder: {is_folder}");
        setup.read_in("pt-BR").0.unwrap();
        assert_eq!(setup.pages_read(), SCANNED);
        assert!(setup.store.ocr.page(&book, 2).unwrap().is_some());
        assert_eq!(setup.store.library.highlights(&book).unwrap(), before);
        store = setup.store;
    }
}

/// `content.db` was made again from the file, which has no text in these pages.
#[test]
fn the_text_lost_from_the_book_comes_back_without_reading_again() {
    let setup = setup("content-lost");
    setup.read_in("pt-BR").0.unwrap();
    setup.pages_read();
    let mut segments = setup.store.content.segments(&setup.book).unwrap();
    for segment in segments.iter_mut().filter(|segment| segment.needs_ocr) {
        segment.text.clear();
    }
    let content = &setup.store.content;
    content.save(&setup.book, 1, &segments, &[]).unwrap();
    assert_eq!(setup.read_in("pt-BR").0, Ok(Ended::Finished));
    assert!(setup.pages_read().is_empty());
    assert_eq!(setup.hits("chamada três"), [3]);
}
