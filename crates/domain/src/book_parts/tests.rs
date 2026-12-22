use super::*;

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

// --- slice_units ---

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
fn the_context_line_says_where_the_reader_is_and_how_far_they_read() {
    let line = context_line(0.423, 0.456);
    assert!(line.contains("42%"), "{line}");
    assert!(line.contains("45%"), "{line}");
    assert!(!line.to_lowercase().contains("spoiler"), "{line}");
}
