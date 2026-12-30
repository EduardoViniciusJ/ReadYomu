use serde_json::{Value, json};

use super::*;

const CFI: &str = "epubcfi(/6/4!/4/2,/1:0,/1:9)";

fn at(segment: u32, offset: u32) -> Location {
    Location { segment, offset }
}

/// Reads an anchor and checks it in a book with `pages` pages (PDF only).
fn highlight(format: BookFormat, at: Location, anchor: Value, pages: Option<u32>) -> &'static str {
    let anchor: Result<HighlightAnchor, _> = serde_json::from_value(anchor);
    let result = match anchor {
        Ok(anchor) => anchor.check(format, at, pages),
        Err(_) => return "unreadable",
    };
    result.map_or_else(DomainError::code, |()| "ok")
}

fn note(format: BookFormat, at: Location, anchor: Value) -> &'static str {
    let anchor: Result<NoteAnchor, _> = serde_json::from_value(anchor);
    let result = match anchor {
        Ok(anchor) => anchor.check(format, at, Some(7)),
        Err(_) => return "unreadable",
    };
    result.map_or_else(DomainError::code, |()| "ok")
}

fn rect(x: f64, y: f64, w: f64, h: f64) -> Value {
    json!({ "x": x, "y": y, "w": w, "h": h })
}

fn part(page: u32) -> Value {
    json!({ "page": page, "start": 0, "end": 5, "rects": [rect(0.1, 0.2, 0.5, 0.02)] })
}

/// A PDF of 7 pages, with the highlight starting on page `segment`.
fn pdf(segment: u32, parts: Vec<Value>) -> &'static str {
    let anchor = json!({ "parts": parts });
    highlight(BookFormat::Pdf, at(segment, 200), anchor, Some(7))
}

fn pdf_rect(rect: Value) -> &'static str {
    pdf(
        0,
        vec![json!({ "page": 0, "start": 0, "end": 5, "rects": [rect] })],
    )
}

#[test]
fn tags_round_trip_and_unknown_ones_are_refused() {
    for tag in ["yellow", "green", "blue", "pink", "orange"] {
        assert_eq!(HighlightColor::from_tag(tag).unwrap().tag(), tag);
    }
    assert_eq!(HighlightColor::from_tag("#ffff00"), None);
    for tag in ["user", "ai"] {
        assert_eq!(NoteSource::from_tag(tag).unwrap().tag(), tag);
    }
    assert_eq!(NoteSource::from_tag("User"), None);
}

#[test]
fn each_format_takes_only_its_own_anchor() {
    let anchors = [
        (BookFormat::Epub, json!({ "cfi": CFI })),
        (BookFormat::Txt, json!({ "cfi": CFI, "start": 3, "end": 9 })),
        (BookFormat::Pdf, json!({ "parts": [part(0)] })),
    ];
    for (format, _) in &anchors {
        for (owner, anchor) in &anchors {
            let expected = if format == owner {
                "ok"
            } else {
                "invalid_anchor"
            };
            let found = highlight(*format, at(0, 3), anchor.clone(), Some(7));
            assert_eq!(found, expected, "{owner:?} anchor in {format:?}");
        }
    }
}

#[test]
fn anchors_are_written_the_way_they_were_read() {
    for anchor in [
        json!({ "cfi": CFI }),
        json!({ "cfi": CFI, "start": 3, "end": 9 }),
        json!({ "parts": [part(0), part(1)] }),
    ] {
        let read: HighlightAnchor = serde_json::from_value(anchor.clone()).unwrap();
        assert_eq!(serde_json::to_value(read).unwrap(), anchor);
    }
}

#[test]
fn unknown_or_impossible_fields_are_unreadable() {
    let mut extra_in_part = part(0);
    extra_in_part["color"] = json!("red");
    for anchor in [
        json!(null),
        json!({}),
        json!({ "cfi": CFI, "html": "<b>" }),
        json!({ "cfi": CFI, "start": -1, "end": 9 }),
        json!({ "cfi": CFI, "start": 0.5, "end": 9 }),
        json!({ "parts": [extra_in_part] }),
    ] {
        let found = highlight(BookFormat::Epub, at(0, 0), anchor.clone(), None);
        assert_eq!(found, "unreadable", "{anchor}");
    }
}

#[test]
fn a_cfi_has_its_form_and_a_limit() {
    let epub = |cfi: &str| highlight(BookFormat::Epub, at(2, 0), json!({ "cfi": cfi }), None);
    assert_eq!(epub(CFI), "ok");
    let longest = format!("epubcfi({})", "a".repeat(4_096 - 9));
    assert_eq!(epub(&longest), "ok");
    let too_long = format!("epubcfi({})", "a".repeat(4_096 - 8));
    for cfi in ["", "/6/4", "epubcfi(/6/4", "javascript:alert(1)", &too_long] {
        assert_eq!(epub(cfi), "invalid_anchor", "{}", cfi.len());
    }
}

#[test]
fn a_txt_anchor_covers_some_text() {
    let txt = |segment, start, end| {
        let anchor = json!({ "cfi": CFI, "start": start, "end": end });
        highlight(BookFormat::Txt, at(segment, 0), anchor, None)
    };
    assert_eq!(txt(0, 3, 4), "ok");
    assert_eq!(txt(0, 3, 3), "invalid_anchor");
    assert_eq!(txt(0, 4, 3), "invalid_anchor");
    // A TXT is a single segment.
    assert_eq!(txt(1, 3, 4), "invalid_value");
}

#[test]
fn pdf_pages_count_from_zero_up_to_the_last_one() {
    assert_eq!(pdf(0, vec![part(0)]), "ok");
    assert_eq!(pdf(6, vec![part(6)]), "ok");
    assert_eq!(pdf(7, vec![part(7)]), "invalid_anchor");
    assert_eq!(pdf(6, vec![part(6), part(7)]), "invalid_anchor");
}

#[test]
fn without_a_page_count_the_import_limit_holds() {
    let last = |page| {
        let anchor = json!({ "parts": [part(page)] });
        highlight(BookFormat::Pdf, at(page, 0), anchor, None)
    };
    assert_eq!(last(4_999), "ok");
    assert_eq!(last(5_000), "invalid_anchor");
}

#[test]
fn pdf_parts_follow_the_pages_from_the_segment() {
    assert_eq!(pdf(2, vec![part(2), part(3), part(5)]), "ok");
    assert_eq!(pdf(2, vec![]), "invalid_anchor");
    assert_eq!(pdf(2, vec![part(3)]), "invalid_anchor");
    assert_eq!(pdf(2, vec![part(2), part(2)]), "invalid_anchor");
    assert_eq!(pdf(3, vec![part(3), part(2)]), "invalid_anchor");

    let parts = |count| {
        let anchor = json!({ "parts": (0..count).map(part).collect::<Vec<_>>() });
        highlight(BookFormat::Pdf, at(0, 0), anchor, Some(100))
    };
    assert_eq!(parts(20), "ok");
    assert_eq!(parts(21), "invalid_anchor");
}

#[test]
fn a_pdf_part_covers_text_and_has_rectangles() {
    let with = |start: u32, end: u32, rects: usize| {
        let rects = vec![rect(0.1, 0.2, 0.5, 0.02); rects];
        pdf(
            0,
            vec![json!({ "page": 0, "start": start, "end": end, "rects": rects })],
        )
    };
    assert_eq!(with(0, 1, 200), "ok");
    assert_eq!(with(0, 1, 201), "invalid_anchor");
    assert_eq!(with(0, 1, 0), "invalid_anchor");
    assert_eq!(with(1, 1, 1), "invalid_anchor");
}

#[test]
fn rectangles_stay_on_the_page_but_for_rounding() {
    assert_eq!(pdf_rect(rect(0.0, 0.0, 1.0, 1.0)), "ok");
    assert_eq!(pdf_rect(rect(-0.0005, 0.5, 1.0005, 0.5005)), "ok");
    for (x, y, w, h) in [
        (0.5, 0.5, 0.0, 0.1),
        (0.5, 0.5, 0.1, 0.0),
        (0.5, 0.5, -0.1, 0.1),
        (-0.01, 0.5, 0.1, 0.1),
        (0.5, -0.01, 0.1, 0.1),
        (0.95, 0.5, 0.1, 0.1),
        (0.5, 0.95, 0.1, 0.1),
        (0.5, 0.5, 1e300, 0.1),
    ] {
        assert_eq!(
            pdf_rect(rect(x, y, w, h)),
            "invalid_anchor",
            "{x} {y} {w} {h}"
        );
    }
}

#[test]
fn a_pdf_location_is_a_height_up_to_1000() {
    let height = |offset| {
        let anchor = json!({ "parts": [part(0)] });
        highlight(BookFormat::Pdf, at(0, offset), anchor, Some(7))
    };
    assert_eq!(height(1_000), "ok");
    assert_eq!(height(1_001), "invalid_value");
}

#[test]
fn a_note_is_attached_to_a_point() {
    let text = json!({ "cfi": "epubcfi(/6/4!/4/2/1:0)" });
    let page = |page: u32, y: f64| json!({ "page": page, "y": y });
    assert_eq!(note(BookFormat::Epub, at(2, 40), text.clone()), "ok");
    assert_eq!(note(BookFormat::Txt, at(0, 40), text.clone()), "ok");
    assert_eq!(note(BookFormat::Pdf, at(0, 0), page(0, 0.0)), "ok");
    assert_eq!(note(BookFormat::Pdf, at(6, 1_000), page(6, 1.0)), "ok");

    assert_eq!(
        note(BookFormat::Txt, at(1, 0), text.clone()),
        "invalid_value"
    );
    assert_eq!(note(BookFormat::Pdf, at(0, 0), text), "invalid_anchor");
    let epub = note(BookFormat::Epub, at(0, 0), page(0, 0.5));
    assert_eq!(epub, "invalid_anchor");
    for (segment, anchor) in [(7, page(7, 0.5)), (1, page(0, 0.5)), (0, page(0, 1.1))] {
        let found = note(BookFormat::Pdf, at(segment, 0), anchor.clone());
        assert_eq!(found, "invalid_anchor", "{segment} {anchor}");
    }
    assert_eq!(
        note(BookFormat::Epub, at(0, 0), json!({ "cfi": CFI, "y": 1 })),
        "unreadable"
    );
}

#[test]
fn a_note_of_a_pdf_may_tell_how_far_across_the_page() {
    let page = |x: f64| json!({ "page": 2, "y": 0.5, "x": x });
    for x in [0.0, 0.75, 1.0] {
        assert_eq!(note(BookFormat::Pdf, at(2, 500), page(x)), "ok", "{x}");
        let read: NoteAnchor = serde_json::from_value(page(x)).unwrap();
        assert_eq!(serde_json::to_value(read).unwrap(), page(x));
    }
    for x in [-0.1, 1.1] {
        let found = note(BookFormat::Pdf, at(2, 500), page(x));
        assert_eq!(found, "invalid_anchor", "{x}");
    }
    // One saved before stays as it was.
    let old = json!({ "page": 2, "y": 0.5 });
    let read: NoteAnchor = serde_json::from_value(old.clone()).unwrap();
    assert_eq!(serde_json::to_value(read).unwrap(), old);
}

#[test]
fn quote_and_context_are_limited_in_utf16_units() {
    let check = |quote: &str, prefix: &str, suffix: &str| {
        check_quote(quote, prefix, suffix).map_or_else(DomainError::code, |()| "ok")
    };
    assert_eq!(check("coração 📚", "", ""), "ok");
    assert_eq!(check("", "a", "a"), "invalid_quote");
    assert_eq!(check(" \n\u{a0}", "a", "a"), "invalid_quote");

    // `ã` is one unit (two bytes) and `📚` is two units (one character).
    assert_eq!(check(&"ã".repeat(20_000), "", ""), "ok");
    assert_eq!(check(&"ã".repeat(20_001), "", ""), "invalid_quote");
    assert_eq!(check(&"📚".repeat(10_000), "", ""), "ok");
    assert_eq!(check(&"📚".repeat(10_001), "", ""), "invalid_quote");
    assert_eq!(check("a", &"ã".repeat(32), &"📚".repeat(16)), "ok");
    assert_eq!(check("a", &"ã".repeat(33), ""), "invalid_quote");
    assert_eq!(check("a", "", &"📚".repeat(17)), "invalid_quote");
}

#[test]
fn notes_have_text_and_a_limit_in_utf16_units() {
    let check = |text: &str| check_note(text).map_or_else(DomainError::code, |()| "ok");
    assert_eq!(check("Reler 📚"), "ok");
    assert_eq!(check(""), "note_empty");
    assert_eq!(check(" \n\t\u{a0}"), "note_empty");
    assert_eq!(check(&"ã".repeat(10_000)), "ok");
    assert_eq!(check(&"📚".repeat(5_000)), "ok");
    assert_eq!(check(&"📚".repeat(5_001)), "note_too_long");
}

#[test]
fn the_same_text_may_have_other_white_space() {
    assert!(same_text("a\n b\u{a0}c", "a b\u{feff} c"));
    assert!(!same_text("a b", "a B"));
    assert!(!same_text("a b", "a b c"));
}

// --- T40: where a passage starts ---

#[test]
fn a_passage_starts_where_its_highlight_does() {
    let cfi = "epubcfi(/6/4!/4/2,/1:0,/1:9)";
    let at = Location {
        segment: 0,
        offset: 40,
    };
    for (format, anchor) in [
        (BookFormat::Epub, HighlightAnchor::Epub { cfi: cfi.into() }),
        (
            BookFormat::Txt,
            HighlightAnchor::Txt {
                cfi: cfi.into(),
                start: 40,
                end: 49,
            },
        ),
    ] {
        let start = anchor.start_point().expect("a point");
        assert_eq!(start, NoteAnchor::Text { cfi: cfi.into() }, "{format:?}");
        assert_eq!(start.check(format, at, None), Ok(()));
    }
}

/// The page may be shown in two halves: `x` tells which one, as in a highlight.
#[test]
fn a_passage_of_a_pdf_starts_at_its_first_line() {
    let rect = |x, y| Rect {
        x,
        y,
        w: 0.2,
        h: 0.02,
    };
    let part = |page, rects| PagePart {
        page,
        start: 0,
        end: 9,
        rects,
    };
    let anchor = HighlightAnchor::Pdf {
        parts: vec![
            part(3, vec![rect(0.5, 0.25), rect(0.1, 0.3)]),
            part(4, vec![rect(0.1, 0.0)]),
        ],
    };
    let start = anchor.start_point().expect("a point");
    let expected = NoteAnchor::Pdf {
        page: 3,
        y: 0.25,
        x: Some(0.6),
    };
    assert_eq!(start, expected);
    let at = Location {
        segment: 3,
        offset: 250,
    };
    assert_eq!(start.check(BookFormat::Pdf, at, Some(5)), Ok(()));
    assert_eq!(HighlightAnchor::Pdf { parts: vec![] }.start_point(), None);
}
