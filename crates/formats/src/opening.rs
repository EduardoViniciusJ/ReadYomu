//! How a book starts: enough text to fill the sheet drawn as its cover.

use crate::decode_text;

/// More than fits in the sheet of the cover.
pub const MAX_OPENING_CHARS: usize = 1500;

/// Plain text, with every run of spaces as one: nothing of the book's markup.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OpeningParagraph {
    pub heading: bool,
    pub text: String,
}

/// The paragraphs that fit; the last one is cut where the sheet ends.
#[derive(Default)]
pub struct Sheet {
    paragraphs: Vec<OpeningParagraph>,
    chars: usize,
}

impl Sheet {
    pub fn is_full(&self) -> bool {
        self.chars >= MAX_OPENING_CHARS
    }

    /// Text made only of spaces is no paragraph.
    pub fn add(&mut self, heading: bool, text: &str) {
        let mut line = String::new();
        for word in text.split_whitespace() {
            let space = if line.is_empty() { "" } else { " " };
            for character in space.chars().chain(word.chars()) {
                if self.is_full() {
                    break;
                }
                line.push(character);
                self.chars += 1;
            }
        }
        if !line.is_empty() {
            let text = line;
            self.paragraphs.push(OpeningParagraph { heading, text });
        }
    }

    pub fn into_paragraphs(self) -> Vec<OpeningParagraph> {
        self.paragraphs
    }
}

/// The start of a TXT, from its first bytes: they may stop inside a character.
/// Paragraphs are the ones the reader shows: split by blank lines, or one per line
/// when there are none.
pub fn txt_opening(start: &[u8]) -> Vec<OpeningParagraph> {
    let text = decode_text(whole_characters(start));
    let text = text.replace("\r\n", "\n").replace('\r', "\n");
    let blank_lines = text.trim().lines().any(|line| line.trim().is_empty());
    let mut sheet = Sheet::default();
    let mut paragraph = String::new();
    for line in text.lines() {
        if !blank_lines || line.trim().is_empty() {
            sheet.add(false, &std::mem::take(&mut paragraph));
        }
        paragraph.push_str(line);
        paragraph.push('\n');
    }
    sheet.add(false, &paragraph);
    sheet.into_paragraphs()
}

/// Without the piece of a UTF-8 character at the end, which would make all of it look
/// like an older encoding.
fn whole_characters(bytes: &[u8]) -> &[u8] {
    match std::str::from_utf8(bytes) {
        Err(error) if error.error_len().is_none() && error.valid_up_to() > 0 => {
            &bytes[..error.valid_up_to()]
        }
        _ => bytes,
    }
}
