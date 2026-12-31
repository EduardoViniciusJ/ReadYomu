//! From the boxes of an engine to the text of the page and the place of each word.

use super::{OcrPage, OcrReading, OcrWord, PlacedWord};

/// The words in the upright page of `width` x `height`, which the engine got turned
/// clockwise by `turn` degrees (0, 90, 180 or 270).
pub fn placed(reading: &OcrReading, width: u32, height: u32, turn: u16) -> OcrPage {
    let place = Place::new(reading.angle, f64::from(width), f64::from(height), turn);
    let lines = reading.lines.iter().filter(|line| !line.is_empty());
    OcrPage {
        width,
        height,
        angle: half_turn(reading.angle - f64::from(turn)),
        lines: lines.map(|line| placed_line(line, &place)).collect(),
    }
}

fn placed_line(line: &[OcrWord], place: &Place) -> Vec<PlacedWord> {
    // A word without tall letters has a shorter box: the line is as tall as all of them.
    let top = line.iter().map(|word| word.y).fold(f64::INFINITY, f64::min);
    let bottom = line.iter().map(|word| word.y + word.h);
    let bottom = bottom.fold(f64::NEG_INFINITY, f64::max);
    let nexts = line.iter().skip(1).map(Some).chain([None]);
    let word = |(word, next): (&OcrWord, Option<&OcrWord>)| {
        let (x, y) = place.in_page(word.x, top);
        PlacedWord {
            text: word.text.clone(),
            space: next.is_some_and(|next| has_space_between(&word.text, &next.text)),
            x,
            y,
            w: word.w,
            h: bottom - top,
        }
    };
    line.iter().zip(nexts).map(word).collect()
}

/// From the straightened image the engine measures in to the page.
struct Place {
    sin: f64,
    cos: f64,
    /// Of the page.
    width: f64,
    height: f64,
    turn: u16,
}

impl Place {
    fn new(angle: f64, width: f64, height: f64, turn: u16) -> Self {
        let (sin, cos) = angle.to_radians().sin_cos();
        Self {
            sin,
            cos,
            width,
            height,
            turn,
        }
    }

    fn in_page(&self, x: f64, y: f64) -> (f64, f64) {
        let on_side = matches!(self.turn, 90 | 270);
        let (width, height) = if on_side {
            (self.height, self.width)
        } else {
            (self.width, self.height)
        };
        let (dx, dy) = (x - width / 2.0, y - height / 2.0);
        // In the image the engine got.
        let x = width / 2.0 + dx * self.cos - dy * self.sin;
        let y = height / 2.0 + dx * self.sin + dy * self.cos;
        match self.turn {
            90 => (y, self.height - x),
            180 => (self.width - x, self.height - y),
            270 => (self.width - y, x),
            _ => (x, y),
        }
    }
}

/// The same angle from -180 to 180, without -180.
fn half_turn(angle: f64) -> f64 {
    let angle = angle.rem_euclid(360.0);
    if angle > 180.0 { angle - 360.0 } else { angle }
}

fn has_space_between(word: &str, next: &str) -> bool {
    let joined = |char: Option<char>| char.is_some_and(is_unspaced);
    !(joined(word.chars().last()) && joined(next.chars().next()))
}

/// Chinese and Japanese, which have no spaces between words, and their punctuation.
pub(super) fn is_unspaced(char: char) -> bool {
    matches!(char,
        '\u{3000}'..='\u{30FF}'
        | '\u{31F0}'..='\u{31FF}'
        | '\u{3400}'..='\u{4DBF}'
        | '\u{4E00}'..='\u{9FFF}'
        | '\u{F900}'..='\u{FAFF}'
        | '\u{FF00}'..='\u{FF9F}'
        | '\u{20000}'..='\u{323AF}')
}

impl OcrPage {
    /// The text as in the pages that already have one: lines end in `\n` and a word split
    /// at the end of a line is whole.
    pub fn text(&self) -> String {
        let mut text = String::new();
        for line in &self.lines {
            let start = line.first().map_or("", |word| &word.text);
            if is_split(&text, start) {
                text.pop();
            } else if !text.is_empty() {
                text.push('\n');
            }
            for word in line {
                text.push_str(&word.text);
                if word.space {
                    text.push(' ');
                }
            }
        }
        text
    }
}

/// `cora-` and then `ção`: a hyphen after a letter and a small letter to go on.
fn is_split(text: &str, next: &str) -> bool {
    let before = text.strip_suffix('-');
    before.is_some_and(|before| before.ends_with(char::is_alphabetic))
        && next.starts_with(char::is_lowercase)
}
