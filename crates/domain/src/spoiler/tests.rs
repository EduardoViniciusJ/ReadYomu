use super::*;
use crate::{HighlightAnchor, PagePart, Rect, TocItem};

fn at(segment: u32, offset: u32) -> Location {
    Location { segment, offset }
}

fn item(depth: u32, title: &str, segment: u32) -> TocItem {
    TocItem {
        depth,
        title: title.into(),
        segment,
        fragment: None,
    }
}

// --- Reach::allows ---

#[test]
fn with_the_mode_off_everything_is_allowed() {
    let reach = Reach::everything();
    assert!(reach.allows(at(900, 900)));
    assert_eq!(reach.limit(), None);
}

#[test]
fn with_the_mode_on_only_what_was_read_is_allowed() {
    let reach = Reach::until(at(3, 120));
    assert!(reach.allows(at(0, 0)));
    assert!(reach.allows(at(3, 120)), "the exact place read is allowed");
    assert!(!reach.allows(at(3, 121)), "one unit later is not");
    assert!(!reach.allows(at(4, 0)), "the next chapter is not");
    assert_eq!(reach.limit(), Some(at(3, 120)));
}

// --- Reach::visible ---

#[test]
fn with_the_mode_off_the_whole_text_is_visible() {
    let text = "Everything happens here.";
    let visible = Reach::everything().visible(BookFormat::Epub, 9, text);
    assert_eq!(visible, text);
}

#[test]
fn chapters_before_the_one_read_are_whole_and_after_it_are_empty() {
    let reach = Reach::until(at(2, 5));
    assert_eq!(reach.visible(BookFormat::Epub, 1, "Before."), "Before.");
    assert_eq!(reach.visible(BookFormat::Epub, 3, "The ending."), "");
}

#[test]
fn the_chapter_being_read_is_cut_where_the_reading_stopped() {
    let reach = Reach::until(at(2, 5));
    assert_eq!(reach.visible(BookFormat::Epub, 2, "Hello, world"), "Hello");
    assert_eq!(reach.visible(BookFormat::Txt, 2, "Hello, world"), "Hello");
}

#[test]
fn the_cut_counts_utf16_units_and_never_splits_a_character() {
    // "é" is one unit, the emoji two: "é😀x" has four.
    let text = "é😀x";
    assert_eq!(
        Reach::until(at(0, 3)).visible(BookFormat::Txt, 0, text),
        "é😀"
    );
    // Between the two halves of the emoji: the emoji is left out.
    assert_eq!(
        Reach::until(at(0, 2)).visible(BookFormat::Txt, 0, text),
        "é"
    );
    assert_eq!(
        Reach::until(at(0, 99)).visible(BookFormat::Txt, 0, text),
        text
    );
}

#[test]
fn pdf_pages_before_are_whole_and_after_are_empty() {
    let reach = Reach::until(at(4, 500));
    assert_eq!(
        reach.visible(BookFormat::Pdf, 3, "Page three."),
        "Page three."
    );
    assert_eq!(reach.visible(BookFormat::Pdf, 5, "Page five."), "");
}

#[test]
fn a_pdf_page_read_to_its_end_is_whole() {
    let text = "first line\nsecond line";
    let reach = Reach::until(at(4, PDF_PAGE_END));
    assert_eq!(reach.visible(BookFormat::Pdf, 4, text), text);
}

#[test]
fn a_pdf_page_read_in_part_stops_at_the_line_before_the_fraction() {
    // 38 characters: the half falls inside the third line, which is left out.
    let text = "line one\nline two\nline three\nline four";
    assert_eq!(text.chars().count(), 38);
    let half = Reach::until(at(4, 500)).visible(BookFormat::Pdf, 4, text);
    assert_eq!(half, "line one\nline two");
}

#[test]
fn a_pdf_page_with_no_line_before_the_fraction_shows_nothing() {
    let text = "one long line without any break in it at all";
    let reach = Reach::until(at(4, 900));
    assert_eq!(reach.visible(BookFormat::Pdf, 4, text), "");
    assert_eq!(
        Reach::until(at(4, 0)).visible(BookFormat::Pdf, 4, "a\nb"),
        ""
    );
}

// --- UTF-16 helpers ---

#[test]
fn units_counts_like_javascript() {
    assert_eq!(units(""), 0);
    assert_eq!(units("abc"), 3);
    assert_eq!(units("é😀x"), 4);
}

#[test]
fn slice_units_takes_a_range_without_splitting_characters() {
    let text = "ab😀cd";
    assert_eq!(slice_units(text, 1, 5), "b😀c");
    assert_eq!(
        slice_units(text, 0, 3),
        "ab",
        "half an emoji at the end is left out"
    );
    assert_eq!(
        slice_units(text, 3, 6),
        "cd",
        "half an emoji at the start is left out"
    );
    assert_eq!(slice_units(text, 4, 99), "cd");
    assert_eq!(slice_units(text, 9, 12), "");
    assert_eq!(slice_units(text, 4, 2), "", "a reversed range is empty");
}

// --- highlight_end ---

#[test]
fn a_text_highlight_ends_after_its_quote() {
    let epub = HighlightAnchor::Epub { cfi: "/6/4".into() };
    let text = "0123456789a 😀 and more";
    let end = highlight_end(BookFormat::Epub, at(2, 10), &epub, "a 😀", Some(text));
    assert_eq!(end, Some(at(2, 14)));
}

#[test]
fn a_txt_highlight_ends_where_its_anchor_says() {
    // The quote is the text with its spaces collapsed: its size is not the end.
    let txt = HighlightAnchor::Txt {
        cfi: "/6/4".into(),
        start: 10,
        end: 30,
    };
    let end = highlight_end(BookFormat::Txt, at(0, 10), &txt, "abc", None);
    assert_eq!(end, Some(at(0, 30)));
}

#[test]
fn an_epub_highlight_ends_where_its_quote_ends_in_the_raw_text() {
    let epub = HighlightAnchor::Epub { cfi: "/6/4".into() };
    // Between paragraphs the book has a line break and spaces; the quote, one break.
    let raw = "First para.\n      Second para goes on.";
    let end = highlight_end(
        BookFormat::Epub,
        at(0, 6),
        &epub,
        "para.\nSecond",
        Some(raw),
    );
    assert_eq!(end, Some(at(0, 24)));
    // Between block elements the book may have no space at all.
    let raw = "aberto”.O mar não respondeu";
    let quote = "aberto”.\nO mar não";
    let end = highlight_end(BookFormat::Epub, at(3, 0), &epub, quote, Some(raw));
    assert_eq!(end, Some(at(3, 17)));
}

#[test]
fn an_epub_highlight_not_found_in_the_text_has_no_end() {
    let epub = HighlightAnchor::Epub { cfi: "/6/4".into() };
    let other = Some("something else entirely");
    assert_eq!(
        highlight_end(BookFormat::Epub, at(0, 0), &epub, "Capitu", other),
        None
    );
    assert_eq!(
        highlight_end(BookFormat::Epub, at(0, 0), &epub, "Capitu", None),
        None
    );
    let short = Some("Capi");
    assert_eq!(
        highlight_end(BookFormat::Epub, at(0, 0), &epub, "Capitu", short),
        None
    );
}

#[test]
fn a_pdf_highlight_ends_at_the_bottom_of_its_last_rectangle() {
    let part = |page, y: f64, h: f64| PagePart {
        page,
        start: 0,
        end: 5,
        rects: vec![Rect {
            x: 0.1,
            y,
            w: 0.2,
            h,
        }],
    };
    let anchor = HighlightAnchor::Pdf {
        parts: vec![part(3, 0.9, 0.05), part(4, 0.10, 0.02)],
    };
    let end = highlight_end(BookFormat::Pdf, at(3, 900), &anchor, "quote", None);
    assert_eq!(end, Some(at(4, 120)));
}

#[test]
fn a_pdf_highlight_without_rectangles_counts_as_its_whole_page() {
    let anchor = HighlightAnchor::Pdf {
        parts: vec![PagePart {
            page: 7,
            start: 0,
            end: 5,
            rects: vec![],
        }],
    };
    let end = highlight_end(BookFormat::Pdf, at(7, 0), &anchor, "quote", None);
    assert_eq!(end, Some(at(7, PDF_PAGE_END)));
}

// --- read_fraction ---

#[test]
fn the_part_read_of_a_text_book_counts_characters() {
    let lengths = [100, 300, 100];
    assert_eq!(read_fraction(BookFormat::Epub, at(0, 0), &lengths), 0.0);
    assert_eq!(read_fraction(BookFormat::Epub, at(1, 150), &lengths), 0.5);
    assert_eq!(read_fraction(BookFormat::Txt, at(2, 100), &lengths), 1.0);
    assert_eq!(read_fraction(BookFormat::Epub, at(9, 9), &lengths), 1.0);
    assert_eq!(read_fraction(BookFormat::Epub, at(0, 0), &[]), 0.0);
}

#[test]
fn the_part_read_of_a_pdf_counts_pages() {
    let pages = [10; 4];
    assert_eq!(read_fraction(BookFormat::Pdf, at(1, 500), &pages), 0.375);
    assert_eq!(
        read_fraction(BookFormat::Pdf, at(3, PDF_PAGE_END), &pages),
        1.0
    );
}

// --- chapters ---

#[test]
fn chapters_follow_the_top_level_of_the_table_of_contents() {
    let toc = [
        item(0, "One", 0),
        item(1, "One, part A", 1),
        item(0, "Two", 2),
        item(0, "Three", 4),
    ];
    let found = chapters(&toc, 6, BookFormat::Epub);
    let ranges: Vec<_> = found
        .iter()
        .map(|c| (c.title.as_deref(), c.first, c.end))
        .collect();
    assert_eq!(
        ranges,
        [
            (Some("One"), 0, 2),
            (Some("Two"), 2, 4),
            (Some("Three"), 4, 6)
        ]
    );
}

#[test]
fn text_before_the_first_entry_is_a_chapter_without_title() {
    let toc = [
        item(0, "One", 2),
        item(0, "One again", 2),
        item(0, "Two", 3),
    ];
    let found = chapters(&toc, 5, BookFormat::Epub);
    let ranges: Vec<_> = found
        .iter()
        .map(|c| (c.title.as_deref(), c.first, c.end))
        .collect();
    assert_eq!(
        ranges,
        [(None, 0, 2), (Some("One"), 2, 3), (Some("Two"), 3, 5)]
    );
}

#[test]
fn entries_out_of_order_or_out_of_the_book_are_left_out() {
    let toc = [item(0, "One", 0), item(0, "Back", 0), item(0, "Gone", 50)];
    let found = chapters(&toc, 3, BookFormat::Epub);
    let ranges: Vec<_> = found
        .iter()
        .map(|c| (c.title.as_deref(), c.first, c.end))
        .collect();
    assert_eq!(ranges, [(Some("One"), 0, 3)]);
}

#[test]
fn without_a_table_of_contents_each_format_has_its_own_chapters() {
    let epub = chapters(&[], 3, BookFormat::Epub);
    assert_eq!(
        epub.iter().map(|c| (c.first, c.end)).collect::<Vec<_>>(),
        [(0, 1), (1, 2), (2, 3)]
    );
    let txt = chapters(&[], 1, BookFormat::Txt);
    assert_eq!(
        txt.iter().map(|c| (c.first, c.end)).collect::<Vec<_>>(),
        [(0, 1)]
    );
    let pdf = chapters(&[], 25, BookFormat::Pdf);
    let pdf: Vec<_> = pdf.iter().map(|c| (c.first, c.end)).collect();
    assert_eq!(
        pdf,
        [
            (0, PDF_PAGES_PER_CHAPTER),
            (PDF_PAGES_PER_CHAPTER, 2 * PDF_PAGES_PER_CHAPTER),
            (2 * PDF_PAGES_PER_CHAPTER, 25)
        ]
    );
    assert!(chapters(&[], 0, BookFormat::Epub).is_empty());
}

#[test]
fn the_chapter_of_a_segment_is_the_one_that_holds_it() {
    let toc = [item(0, "One", 0), item(0, "Two", 2)];
    let found = chapters(&toc, 4, BookFormat::Epub);
    assert_eq!(chapter_of(&found, 0), Some(0));
    assert_eq!(chapter_of(&found, 3), Some(1));
    assert_eq!(chapter_of(&found, 4), None);
}

// --- context_line ---

#[test]
fn the_context_line_says_where_the_reader_is_and_the_mode() {
    let on = context_line(0.423, 0.456, true);
    assert!(on.contains("42%"), "{on}");
    assert!(on.contains("45%"), "{on}");
    assert!(on.contains("No-spoiler mode is ON"), "{on}");
    assert!(on.contains("do not reveal"), "{on}");
    let off = context_line(0.5, 0.5, false);
    assert!(off.contains("No-spoiler mode is off"), "{off}");
    assert!(!off.contains("do not reveal"), "{off}");
}
