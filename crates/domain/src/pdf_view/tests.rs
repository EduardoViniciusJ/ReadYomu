use serde_json::{Value, json};

use super::*;

const PAGES: u32 = 7;

fn plain() -> Value {
    json!({
        "cropMargins": false,
        "splitPages": false,
        "turn": 0,
        "pageTurns": [],
        "content": null
    })
}

fn with(field: &str, value: Value) -> Value {
    let mut view = plain();
    view[field] = value;
    view
}

fn check_in(format: BookFormat, view: Value, pages: Option<u32>) -> &'static str {
    match serde_json::from_value::<PdfView>(view) {
        Ok(view) => view
            .check(format, pages)
            .map_or_else(DomainError::code, |()| "ok"),
        Err(_) => "unreadable",
    }
}

fn check(view: Value) -> &'static str {
    check_in(BookFormat::Pdf, view, Some(PAGES))
}

fn content(odd: Value) -> Value {
    let even = json!({ "x": 0.1, "y": 0.1, "w": 0.8, "h": 0.8 });
    with("content", json!({ "odd": odd, "even": even }))
}

fn area(x: f64, y: f64, w: f64, h: f64) -> Value {
    content(json!({ "x": x, "y": y, "w": w, "h": h }))
}

#[test]
fn the_default_changes_nothing_and_is_written_as_the_window_reads_it() {
    assert_eq!(serde_json::to_value(PdfView::default()).unwrap(), plain());
    assert_eq!(check(plain()), "ok");
}

#[test]
fn a_view_is_written_the_way_it_was_read() {
    let mut view = area(0.125, 0.25, 0.5, 0.5);
    view["cropMargins"] = json!(true);
    view["splitPages"] = json!(true);
    view["turn"] = json!(180);
    view["pageTurns"] = json!([{ "page": 2, "turn": 90 }]);
    let read: PdfView = serde_json::from_value(view.clone()).unwrap();
    assert_eq!(serde_json::to_value(read).unwrap(), view);
    assert_eq!(check(view), "ok");
}

#[test]
fn only_a_pdf_has_pages_to_arrange() {
    for format in [BookFormat::Epub, BookFormat::Txt] {
        let found = check_in(format, plain(), None);
        assert_eq!(found, "invalid_pdf_view", "{format:?}");
    }
}

#[test]
fn pages_turn_a_quarter_at_a_time() {
    for turn in [0, 90, 180, 270] {
        assert_eq!(check(with("turn", json!(turn))), "ok", "{turn}");
        let own = json!([{ "page": 1, "turn": turn }]);
        assert_eq!(check(with("pageTurns", own)), "ok", "{turn}");
    }
    for turn in [1, 45, 360, 450] {
        let found = check(with("turn", json!(turn)));
        assert_eq!(found, "invalid_pdf_view", "{turn}");
        let own = json!([{ "page": 1, "turn": turn }]);
        let found = check(with("pageTurns", own));
        assert_eq!(found, "invalid_pdf_view", "{turn} of one page");
    }
    assert_eq!(check(with("turn", json!(-90))), "unreadable");
}

#[test]
fn a_turned_page_is_in_the_book() {
    let last = |page: u32, pages| {
        let turns = json!([{ "page": page, "turn": 90 }]);
        check_in(BookFormat::Pdf, with("pageTurns", turns), pages)
    };
    assert_eq!(last(6, Some(PAGES)), "ok");
    assert_eq!(last(7, Some(PAGES)), "invalid_pdf_view");
    // A PDF whose number of pages is not known still has a limit.
    assert_eq!(last(4_999, None), "ok");
    assert_eq!(last(5_000, None), "invalid_pdf_view");
}

#[test]
fn each_page_is_turned_once_and_in_order() {
    let turns = |pages: &[u32]| {
        let turns: Vec<_> = pages
            .iter()
            .map(|page| json!({ "page": page, "turn": 90 }))
            .collect();
        check(with("pageTurns", json!(turns)))
    };
    assert_eq!(turns(&[0, 2, 6]), "ok");
    assert_eq!(turns(&[2, 2]), "invalid_pdf_view");
    assert_eq!(turns(&[2, 0]), "invalid_pdf_view");
}

#[test]
fn the_area_without_margins_is_inside_the_page() {
    assert_eq!(check(area(0.0, 0.0, 1.0, 1.0)), "ok");
    for (x, y, w, h) in [
        (-0.1, 0.0, 0.5, 0.5),
        (0.6, 0.0, 0.5, 0.5),
        (0.0, 0.6, 0.5, 0.5),
        (0.0, 0.0, 0.0, 0.5),
        (0.0, 0.0, 0.5, -0.5),
    ] {
        let found = check(area(x, y, w, h));
        assert_eq!(found, "invalid_pdf_view", "{x} {y} {w} {h}");
    }
}

/// Or a saved mistake would leave a sliver of the page, blown up to fill the window.
#[test]
fn the_area_without_margins_is_not_a_sliver() {
    assert_eq!(check(area(0.4, 0.4, 0.1, 0.1)), "ok");
    assert_eq!(check(area(0.4, 0.4, 0.05, 0.5)), "invalid_pdf_view");
    assert_eq!(check(area(0.4, 0.4, 0.5, 0.05)), "invalid_pdf_view");
}

#[test]
fn unknown_fields_are_unreadable() {
    assert_eq!(check(with("zoom", json!(2))), "unreadable");
    let turns = json!([{ "page": 1, "turn": 90, "by": "me" }]);
    assert_eq!(check(with("pageTurns", turns)), "unreadable");
}
