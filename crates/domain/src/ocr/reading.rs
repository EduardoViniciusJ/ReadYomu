//! Reading one page, also when it was scanned on its side.

use super::{
    GrayImage, OcrEngine, OcrError, OcrPage, OcrReading,
    layout::{is_unspaced, placed},
};

/// The same limit as of a page with text: a dense one has a few thousand.
pub const MAX_OCR_PAGE_CHARS: usize = 20_000;

/// Measured in real pages: the ones read well have at least 85% of their characters in
/// what looks like words, and the ones upside down or on their side, 67% at most.
const READS_WELL: f64 = 0.8;
/// Less than this is not text. Tables and formulas are in between.
const IS_TEXT: f64 = 0.4;

/// The text of the page. Empty when what the engine found is not text.
pub fn read_page(
    engine: &dyn OcrEngine,
    image: &GrayImage,
    language: &str,
) -> Result<OcrPage, OcrError> {
    let upright = Attempt::new(engine.read(image, language)?, 0);
    let mut best = upright;
    let mut failed = None;
    // With nothing found, the page is blank: turning it would find nothing too.
    if best.quality.total > 0 && !best.quality.reads_well() {
        for turn in [90, 180, 270] {
            let reading = match engine.read(&turned(image, turn), language) {
                Ok(reading) => reading,
                // What was already read may do.
                Err(OcrError::Failed) => {
                    failed = Some(OcrError::Failed);
                    continue;
                }
                Err(error) => return Err(error),
            };
            let attempt = Attempt::new(reading, turn);
            if attempt.quality.good > best.quality.good {
                best = attempt;
            }
            if best.quality.reads_well() {
                break;
            }
        }
    }
    if !best.quality.is_text() {
        // The turn that failed may be the one with the text.
        if let Some(error) = failed {
            return Err(error);
        }
        best.reading.lines.clear();
    }
    clip(&mut best.reading);
    Ok(placed(&best.reading, image.width, image.height, best.turn))
}

struct Attempt {
    reading: OcrReading,
    turn: u16,
    quality: Quality,
}

impl Attempt {
    fn new(reading: OcrReading, turn: u16) -> Self {
        let quality = Quality::of(&reading);
        Self {
            reading,
            turn,
            quality,
        }
    }
}

/// How much of what was found looks like words, in characters.
struct Quality {
    good: usize,
    total: usize,
}

impl Quality {
    fn of(reading: &OcrReading) -> Self {
        let (mut good, mut total) = (0, 0);
        for word in reading.lines.iter().flatten() {
            let chars = word.text.chars().count();
            total += chars;
            if looks_like_a_word(&word.text) {
                good += chars;
            }
        }
        Self { good, total }
    }

    fn part(&self) -> f64 {
        self.good as f64 / self.total.max(1) as f64
    }

    fn reads_well(&self) -> bool {
        self.part() >= READS_WELL
    }

    fn is_text(&self) -> bool {
        self.part() >= IS_TEXT
    }
}

/// Two letters or more with capitals where they go, a number, or a Chinese character.
/// Single letters do not count: they are what a page on its side is full of.
fn looks_like_a_word(text: &str) -> bool {
    let word = text.trim_matches(|char: char| !char.is_alphanumeric());
    if word.chars().any(is_unspaced) {
        return true;
    }
    if word.chars().nth(1).is_none() {
        return false;
    }
    if word.starts_with(|char: char| char.is_ascii_digit()) {
        return word
            .chars()
            .all(|char| char.is_ascii_digit() || ".,:/-–%".contains(char));
    }
    word.split(['-', '\'', '’']).all(is_cased_as_a_word)
}

fn is_cased_as_a_word(part: &str) -> bool {
    let mut rest = part.chars();
    rest.next();
    part.chars().all(is_letter)
        && (!rest.any(char::is_uppercase) || !part.chars().any(char::is_lowercase))
}

/// Also the accents some writings have apart from the letter.
fn is_letter(char: char) -> bool {
    char.is_alphabetic() || matches!(char, '\u{300}'..='\u{36F}' | '\u{900}'..='\u{DFF}')
}

/// A hostile page can have any number of words.
fn clip(reading: &mut OcrReading) {
    let mut left = MAX_OCR_PAGE_CHARS;
    for line in &mut reading.lines {
        let fits = |word: &&mut super::OcrWord| {
            // With the space or the line break after it.
            let chars = word.text.chars().count() + 1;
            let fits = chars <= left;
            left = if fits { left - chars } else { 0 };
            fits
        };
        let kept = line.iter_mut().take_while(fits).count();
        line.truncate(kept);
    }
}

/// The image turned clockwise by `turn` degrees (90, 180 or 270).
fn turned(image: &GrayImage, turn: u16) -> GrayImage {
    let (width, height) = (image.width as usize, image.height as usize);
    let at = |x: usize, y: usize| image.pixels.get(y * width + x).copied().unwrap_or(255);
    let mut pixels = Vec::with_capacity(width * height);
    if turn == 180 {
        pixels.extend(image.pixels.iter().rev());
        return GrayImage { pixels, ..*image };
    }
    for row in 0..width {
        pixels.extend((0..height).map(|column| match turn {
            90 => at(row, height - 1 - column),
            _ => at(width - 1 - row, column),
        }));
    }
    GrayImage {
        width: image.height,
        height: image.width,
        pixels,
    }
}
