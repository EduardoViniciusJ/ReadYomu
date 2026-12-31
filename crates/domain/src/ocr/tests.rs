use std::sync::Mutex;

use super::*;

fn word(text: &str, x: f64, y: f64, w: f64, h: f64) -> OcrWord {
    let text = text.to_owned();
    OcrWord { text, x, y, w, h }
}

/// Lines of words one after the other, where the place does not matter.
fn reading(lines: &[&str]) -> OcrReading {
    let line = |(row, line): (usize, &&str)| {
        let words = line.split(' ').enumerate();
        let word = |(at, text)| word(text, at as f64 * 10.0, row as f64 * 10.0, 9.0, 8.0);
        words.map(word).collect()
    };
    OcrReading {
        angle: 0.0,
        lines: lines.iter().enumerate().map(line).collect(),
    }
}

fn text(lines: &[&str]) -> String {
    placed(&reading(lines), 1000, 1000, 0).text()
}

#[track_caller]
fn assert_near(found: (f64, f64), wanted: (f64, f64)) {
    let near = (found.0 - wanted.0).abs() < 1.5 && (found.1 - wanted.1).abs() < 1.5;
    assert!(near, "found {found:?}, wanted {wanted:?}");
}

// --- The text ---

#[test]
fn words_have_a_space_between_and_lines_end_in_a_line_break() {
    assert_eq!(
        text(&["Uma noite", "destas, vindo"]),
        "Uma noite\ndestas, vindo"
    );
}

#[test]
fn a_word_split_at_the_end_of_a_line_is_whole() {
    assert_eq!(text(&["meu cora-", "ção partido"]), "meu coração partido");
}

#[test]
fn other_hyphens_at_the_end_of_a_line_stay() {
    assert_eq!(
        text(&["entre 1990-", "2000 e Rio-", "São Paulo -", "sim"]),
        "entre 1990-\n2000 e Rio-\nSão Paulo -\nsim"
    );
}

/// The engine gives each character as a word.
#[test]
fn chinese_and_japanese_have_no_spaces_between_characters() {
    assert_eq!(
        text(&["吾 輩 は 猫 で あ る", "Rust を 学 ぶ"]),
        "吾輩は猫である\nRust を学ぶ"
    );
}

#[test]
fn korean_keeps_its_spaces() {
    assert_eq!(text(&["나는 고양이"]), "나는 고양이");
}

// --- The places ---

#[test]
fn the_words_of_a_line_are_as_tall_as_the_line() {
    let line = vec![
        word("com", 10.0, 26.0, 30.0, 14.0),
        word("flor", 50.0, 20.0, 30.0, 20.0),
        word("água", 90.0, 18.0, 30.0, 28.0),
    ];
    let reading = OcrReading {
        angle: 0.0,
        lines: vec![line],
    };
    let page = placed(&reading, 200, 100, 0);
    assert_eq!((page.width, page.height), (200, 100));
    let boxes: Vec<_> = page.lines[0].iter().map(|w| (w.x, w.y, w.w, w.h)).collect();
    assert_eq!(
        boxes,
        [
            (10.0, 18.0, 30.0, 28.0),
            (50.0, 18.0, 30.0, 28.0),
            (90.0, 18.0, 30.0, 28.0)
        ]
    );
    let spaces: Vec<_> = page.lines[0].iter().map(|word| word.space).collect();
    assert_eq!(spaces, [true, true, false]);
}

/// Measured with the engine of Windows: the page of 1551 x 2200 with a word at (211, 270)
/// was turned 8 degrees to the left, and it answered (355, 368) with the angle -7.9.
#[test]
fn a_tilted_page_has_its_words_where_they_are_seen() {
    let (width, height) = (1842, 2394);
    let reading = OcrReading {
        angle: -7.9,
        lines: vec![vec![word("com", 355.0, 368.0, 60.0, 20.0)]],
    };
    let page = placed(&reading, width, height, 0);
    assert!((page.angle + 7.9).abs() < 1e-9, "{}", page.angle);
    let (sin, cos) = (-7.9_f64).to_radians().sin_cos();
    let (dx, dy) = (355.0 - 921.0, 368.0 - 1197.0);
    let wanted = (921.0 + dx * cos - dy * sin, 1197.0 + dx * sin + dy * cos);
    // Down and to the left of where it was in the straight page.
    assert!(wanted.0 < 355.0 && wanted.1 > 368.0);
    let com = page.lines.first().map(|line| (line[0].x, line[0].y));
    assert_near(com.expect("the word is there"), wanted);
}

/// The page is 100 x 200, and the engine read it turned by each quarter.
#[test]
fn a_page_read_on_its_side_has_its_words_in_the_upright_page() {
    // Where a word at (10, 20) of the turned image starts in the page, and its angle.
    let cases = [
        (90, (20.0, 190.0), -90.0),
        (180, (90.0, 180.0), 180.0),
        (270, (80.0, 10.0), 90.0),
    ];
    for (turn, corner, angle) in cases {
        let reading = OcrReading {
            angle: 0.0,
            lines: vec![vec![word("lado", 10.0, 20.0, 40.0, 12.0)]],
        };
        let page = placed(&reading, 100, 200, turn);
        assert_eq!((page.width, page.height), (100, 200));
        let line = page.lines.first().expect("the line is there");
        assert_near((line[0].x, line[0].y), corner);
        assert_eq!((line[0].w, line[0].h), (40.0, 12.0));
        assert!((page.angle - angle).abs() < 1e-9, "{turn}: {}", page.angle);
    }
}

// --- Reading a page ---

const GOOD: &[&str] = &["a qual o santo lava", "parentes com faro para os"];
/// Real answers for a page upside down and for one on its side.
const JUNK: &[&str] = &["•sa1uapecIL1! as-tueAeuv1", "oe5e1sa ep 0 o ;1 -eôo.vlv0l"];
const SIDE_JUNK: &[&str] = &["o", "0", "o o", "1 0", "o"];

/// Reads well only the image turned so that its first pixel is black.
struct Fake {
    upright: &'static [&'static str],
    turned: &'static [&'static str],
    sizes: Mutex<Vec<(u32, u32)>>,
}

impl Fake {
    fn new(upright: &'static [&'static str], turned: &'static [&'static str]) -> Self {
        let sizes = Mutex::default();
        Self {
            upright,
            turned,
            sizes,
        }
    }

    fn calls(&self) -> Vec<(u32, u32)> {
        self.sizes.lock().unwrap().clone()
    }
}

impl OcrEngine for Fake {
    fn name(&self) -> &'static str {
        "fake"
    }

    fn languages(&self) -> Vec<String> {
        vec!["pt-BR".into()]
    }

    fn read(&self, image: &GrayImage, language: &str) -> Result<OcrReading, OcrError> {
        assert_eq!(language, "pt-BR");
        self.sizes.lock().unwrap().push((image.width, image.height));
        let is_upright = image.pixels[0] == 0;
        Ok(reading(if is_upright {
            self.upright
        } else {
            self.turned
        }))
    }
}

/// 2 x 3, white, with one black pixel.
fn image(black: usize) -> GrayImage {
    let mut pixels = vec![255; 6];
    pixels[black] = 0;
    GrayImage {
        width: 2,
        height: 3,
        pixels,
    }
}

#[test]
fn a_page_that_reads_well_is_read_once() {
    let engine = Fake::new(GOOD, JUNK);
    let page = read_page(&engine, &image(0), "pt-BR").unwrap();
    assert_eq!(
        page.text(),
        "a qual o santo lava\nparentes com faro para os"
    );
    assert_eq!(engine.calls(), [(2, 3)]);
}

#[test]
fn a_page_on_its_side_or_upside_down_is_turned_until_it_reads() {
    // The corner that comes to the top left with each turn to the right.
    for (black, angle) in [(4, -90.0), (5, 180.0), (1, 90.0)] {
        let engine = Fake::new(GOOD, SIDE_JUNK);
        let page = read_page(&engine, &image(black), "pt-BR").unwrap();
        assert!(page.text().starts_with("a qual o santo"), "{angle}");
        assert!((page.angle - angle).abs() < 1e-9, "{angle}: {}", page.angle);
        assert_eq!((page.width, page.height), (2, 3));
        assert!(engine.calls().len() > 1);
    }
}

/// Half read is better than nothing: tables and formulas are never clean.
#[test]
fn the_best_of_bad_readings_stays() {
    const TABLE: &[&str] = &["Ano Total", "1990 25", "1991 3 x 7 %"];
    let page = read_page(&Fake::new(TABLE, SIDE_JUNK), &image(0), "pt-BR").unwrap();
    assert_eq!(page.text(), "Ano Total\n1990 25\n1991 3 x 7 %");
}

/// Reads the page upright and fails when it is turned.
struct FailsTurned(&'static [&'static str]);

impl OcrEngine for FailsTurned {
    fn name(&self) -> &'static str {
        "fails turned"
    }

    fn languages(&self) -> Vec<String> {
        Vec::new()
    }

    fn read(&self, image: &GrayImage, _: &str) -> Result<OcrReading, OcrError> {
        if image.pixels[0] != 0 {
            return Err(OcrError::Failed);
        }
        Ok(reading(self.0))
    }
}

#[test]
fn a_turn_that_fails_does_not_lose_what_was_read_upright() {
    const TABLE: &[&str] = &["Ano Total", "1990 25", "3 x 7 % = + 5 y z"];
    let page = read_page(&FailsTurned(TABLE), &image(0), "pt-BR").expect("read");
    assert_eq!(page.text(), "Ano Total\n1990 25\n3 x 7 % = + 5 y z");
}

/// It may be on its side: saved as empty, nobody would read it again.
#[test]
fn a_page_is_not_empty_while_a_turn_of_it_failed() {
    let page = read_page(&FailsTurned(SIDE_JUNK), &image(0), "pt-BR");
    assert_eq!(page.unwrap_err(), OcrError::Failed);
}

/// The marks an engine sees in a photo must not end up in the search.
#[test]
fn what_is_not_text_leaves_the_page_empty() {
    let engine = Fake::new(SIDE_JUNK, SIDE_JUNK);
    let page = read_page(&engine, &image(0), "pt-BR").unwrap();
    assert_eq!(page.text(), "");
    assert_eq!(engine.calls().len(), 4);
}

#[test]
fn a_page_with_nothing_is_not_turned() {
    let engine = Fake::new(&[], &[]);
    let page = read_page(&engine, &image(0), "pt-BR").unwrap();
    assert!(page.lines.is_empty());
    assert_eq!(engine.calls().len(), 1);
}

#[test]
fn a_page_has_a_limit_of_text() {
    struct Endless;
    impl OcrEngine for Endless {
        fn name(&self) -> &'static str {
            "endless"
        }
        fn languages(&self) -> Vec<String> {
            Vec::new()
        }
        fn read(&self, _: &GrayImage, _: &str) -> Result<OcrReading, OcrError> {
            Ok(reading(&["palavra repetida sem fim"; 5_000]))
        }
    }
    let text = read_page(&Endless, &image(0), "pt-BR").unwrap().text();
    let chars = text.chars().count();
    assert!(
        chars > MAX_OCR_PAGE_CHARS / 2 && chars <= MAX_OCR_PAGE_CHARS,
        "{chars}"
    );
}

// --- The language ---

fn tags(tags: &[&str]) -> Vec<String> {
    tags.iter().map(|&tag| tag.to_owned()).collect()
}

#[test]
fn the_language_is_the_same_tag_or_the_one_of_another_country() {
    let installed = tags(&["en-US", "pt-PT", "pt-BR", "zh-Hans-CN"]);
    let found = |wanted| ocr_language(wanted, &installed);
    assert_eq!(found("pt-BR").as_deref(), Some("pt-BR"));
    assert_eq!(found("PT-br").as_deref(), Some("pt-BR"));
    assert_eq!(found("pt").as_deref(), Some("pt-PT"));
    assert_eq!(found("en-GB").as_deref(), Some("en-US"));
    assert_eq!(found("zh").as_deref(), Some("zh-Hans-CN"));
    assert_eq!(found("ja"), None);
    assert_eq!(found("p"), None);
}

/// Traditional and simplified Chinese are not the same letters.
#[test]
fn a_chinese_writing_does_not_read_the_other() {
    let installed = tags(&["zh-Hans-CN"]);
    assert_eq!(
        ocr_language("zh-Hans", &installed).as_deref(),
        Some("zh-Hans-CN")
    );
    assert_eq!(ocr_language("zh-Hant", &installed), None);
    assert_eq!(ocr_language("zh-TW", &installed), None);
}

#[test]
fn only_a_latin_language_stands_in_for_another() {
    let installed = tags(&["ja", "ru", "en-US"]);
    assert_eq!(
        stand_in_language("fr", &installed).as_deref(),
        Some("en-US")
    );
    assert_eq!(stand_in_language("ja", &tags(&["en-US"])), None);
    assert_eq!(stand_in_language("ru", &tags(&["en-US"])), None);
    assert_eq!(stand_in_language("fr", &tags(&["ja", "ru"])), None);
}
