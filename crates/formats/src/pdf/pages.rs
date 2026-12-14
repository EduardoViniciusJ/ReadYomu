//! One text segment per page.

use std::time::Instant;

use pdfium_render::prelude::{PdfDocument, PdfPage, PdfPageObjectsCommon};
use readyomu_domain::{FormatError, TextSegment};

/// A dense book page has a few thousand characters; more is a hostile file.
const MAX_PAGE_CHARS: usize = 20_000;
/// Text of the whole book in bytes, so many full pages cannot fill the memory.
const MAX_BOOK_TEXT: usize = 32 * 1024 * 1024;

/// The text of every page in order. Stops with `TimedOut` past the deadline.
pub fn segments(
    document: &PdfDocument,
    deadline: Instant,
) -> Result<Vec<TextSegment>, FormatError> {
    let pages = document.pages();
    let mut segments = Vec::with_capacity(usize::try_from(pages.len()).unwrap_or(0));
    let mut book_text = 0;
    for index in 0..pages.len() {
        super::check(deadline)?;
        // A page PDFium cannot open keeps its place, empty.
        let segment = pages
            .get(index)
            .map(|page| segment(&page))
            .unwrap_or_default();
        book_text += segment.text.len();
        if book_text > MAX_BOOK_TEXT {
            return Err(FormatError::FileTooLarge);
        }
        segments.push(segment);
    }
    Ok(segments)
}

/// A page without text but with something drawn is a picture: it needs OCR.
/// A blank page does not.
fn segment(page: &PdfPage) -> TextSegment {
    let text = page_text(page);
    let needs_ocr = text.trim().is_empty() && !page.objects().is_empty();
    TextSegment {
        href: None,
        text: if needs_ocr { String::new() } else { text },
        needs_ocr,
    }
}

/// Every character in content order, with the line breaks PDFium adds (its
/// bounded text drops them).
fn page_text(page: &PdfPage) -> String {
    let Ok(text) = page.text() else {
        return String::new();
    };
    let chars = text.chars();
    let chars = chars.iter().take(MAX_PAGE_CHARS);
    clean(chars.filter_map(|char| char.unicode_char()))
}

/// PDFium marks a hyphen that splits a word at the end of a line (`cora-`
/// `ção`) as U+0002 with no line break: dropping it gives `coração`, so search
/// finds the word (T08). Line breaks become `\n`.
fn clean(chars: impl Iterator<Item = char>) -> String {
    chars
        .filter(|&char| char != LINE_END_HYPHEN && char != '\r')
        .collect()
}

const LINE_END_HYPHEN: char = '\u{2}';

#[cfg(test)]
mod tests {
    use super::clean;

    #[test]
    fn line_end_hyphens_go_and_line_breaks_become_newlines() {
        assert_eq!(clean("cora\u{2}ção".chars()), "coração");
        assert_eq!(clean("um\r\ndois".chars()), "um\ndois");
        assert_eq!(
            clean("bem-te-vi 1990-\r\n2000".chars()),
            "bem-te-vi 1990-\n2000"
        );
    }
}
