use super::*;
use crate::{MAX_NOTE_UNITS, MAX_QUOTE_UNITS};

const KINDS: [CanvasNodeKind; 7] = [
    CanvasNodeKind::Highlight,
    CanvasNodeKind::Note,
    CanvasNodeKind::Text,
    CanvasNodeKind::Group,
    CanvasNodeKind::Page,
    CanvasNodeKind::Image,
    CanvasNodeKind::Shape,
];

fn rect(x: f64, y: f64, w: f64, h: f64) -> Result<(), DomainError> {
    CanvasRect { x, y, w, h }.check()
}

#[test]
fn every_kind_is_read_back_from_its_tag() {
    for kind in KINDS {
        assert_eq!(CanvasNodeKind::from_tag(kind.tag()), Some(kind));
    }
    for unknown in ["", "Text", "Image", "video"] {
        assert_eq!(CanvasNodeKind::from_tag(unknown), None, "{unknown}");
    }
}

#[test]
fn the_shapes_are_few() {
    for (shape, tag) in [
        (CanvasShape::Rectangle, "rectangle"),
        (CanvasShape::Ellipse, "ellipse"),
        (CanvasShape::Diamond, "diamond"),
    ] {
        assert_eq!(shape.tag(), tag);
        assert_eq!(CanvasShape::from_tag(tag), Some(shape));
    }
    for unknown in ["", "Ellipse", "star", "M0 0L9 9"] {
        assert_eq!(CanvasShape::from_tag(unknown), None, "{unknown}");
    }
}

#[test]
fn a_color_is_one_of_the_highlights_or_any_hex_in_small_letters() {
    let read = |tag: &str| CanvasColor::from_tag(tag).map(|color| color.to_string());
    for tag in ["yellow", "green", "blue", "pink", "orange", "#a0b1c2"] {
        assert_eq!(read(tag).as_deref(), Some(tag));
    }
    assert_eq!(read("#A0B1C2").as_deref(), Some("#a0b1c2"));
    for bad in [
        "",
        "red",
        "Yellow",
        "#fff",
        "#12345g",
        "123456",
        "#123456; color: red",
        "url(https://example.com)",
    ] {
        assert_eq!(read(bad), None, "{bad}");
    }
}

#[test]
fn a_text_card_has_a_limit_in_utf16_units() {
    let check = |text: &str| CanvasNodeKind::Text.check_body(text);
    assert_eq!(check(""), Ok(()));
    assert_eq!(check(&"é".repeat(MAX_CARD_UNITS)), Ok(()));
    let too_long = Err(DomainError::CanvasTextTooLong);
    assert_eq!(check(&"é".repeat(MAX_CARD_UNITS + 1)), too_long);
    // An emoji counts as two.
    assert_eq!(check(&"😀".repeat(MAX_CARD_UNITS / 2)), Ok(()));
    assert_eq!(check(&"😀".repeat(MAX_CARD_UNITS / 2 + 1)), too_long);
}

#[test]
fn the_longest_highlight_with_the_longest_note_fits_a_text_card() {
    let text = format!(
        "{}\n\n{}",
        "a".repeat(MAX_QUOTE_UNITS),
        "b".repeat(MAX_NOTE_UNITS)
    );
    assert_eq!(CanvasNodeKind::Text.check_body(&text), Ok(()));
    assert!(text.len() <= MAX_CARD_UNITS);
}

#[test]
fn titles_and_labels_are_short() {
    let long = "a".repeat(MAX_CANVAS_LABEL_UNITS + 1);
    let too_long = Err(DomainError::CanvasTextTooLong);
    assert_eq!(CanvasNodeKind::Group.check_body(&long[1..]), Ok(()));
    assert_eq!(CanvasNodeKind::Group.check_body(&long), too_long);
    assert_eq!(check_canvas_label(""), Ok(()));
    assert_eq!(check_canvas_label(&long[1..]), Ok(()));
    assert_eq!(check_canvas_label(&long), too_long);
}

#[test]
fn a_card_that_shows_the_book_holds_no_text_of_its_own() {
    for kind in [CanvasNodeKind::Highlight, CanvasNodeKind::Note] {
        assert_eq!(kind.check_body(""), Ok(()));
        assert_eq!(kind.check_body("copy"), Err(DomainError::InvalidValue));
    }
}

#[test]
fn a_picture_holds_no_text_and_a_page_or_a_shape_as_much_as_a_card() {
    assert_eq!(CanvasNodeKind::Image.check_body(""), Ok(()));
    let caption = CanvasNodeKind::Image.check_body("legenda");
    assert_eq!(caption, Err(DomainError::InvalidValue));
    let long = "é".repeat(MAX_CARD_UNITS + 1);
    let most: String = long.chars().skip(1).collect();
    for kind in [CanvasNodeKind::Page, CanvasNodeKind::Shape] {
        assert_eq!(kind.check_body(""), Ok(()));
        assert_eq!(kind.check_body(&most), Ok(()));
        assert_eq!(kind.check_body(&long), Err(DomainError::CanvasTextTooLong));
    }
}

#[test]
fn places_and_sizes_have_limits() {
    let invalid = Err(DomainError::InvalidValue);
    assert_eq!(rect(-1_000_000.0, 1_000_000.0, 40.0, 10_000.0), Ok(()));
    assert_eq!(rect(0.5, -0.25, 240.0, 120.0), Ok(()));
    for (x, y) in [(1_000_001.0, 0.0), (0.0, -1_000_001.0)] {
        assert_eq!(rect(x, y, 240.0, 120.0), invalid, "{x} {y}");
    }
    for (w, h) in [
        (39.0, 100.0),
        (100.0, 39.0),
        (10_001.0, 100.0),
        (-50.0, 100.0),
    ] {
        assert_eq!(rect(0.0, 0.0, w, h), invalid, "{w} {h}");
    }
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(rect(bad, 0.0, 240.0, 120.0), invalid, "{bad}");
        assert_eq!(rect(0.0, 0.0, 240.0, bad), invalid, "{bad}");
    }
}

#[test]
fn one_save_has_a_limit_of_things() {
    let invalid = Err(DomainError::InvalidValue);
    assert_eq!(check_canvas_changes(0), Ok(()));
    assert_eq!(check_canvas_changes(MAX_CANVAS_CHANGES), Ok(()));
    assert_eq!(check_canvas_changes(MAX_CANVAS_CHANGES + 1), invalid);
}

#[test]
fn the_ai_has_a_limit_of_cards_and_of_arrows() {
    assert_eq!(check_ai_cards(MAX_AI_CARDS), Ok(()));
    let full = Err(DomainError::AiCardsFull);
    assert_eq!(check_ai_cards(MAX_AI_CARDS + 1), full);
    assert_eq!(check_ai_arrows(MAX_AI_ARROWS), Ok(()));
    let full = Err(DomainError::AiArrowsFull);
    assert_eq!(check_ai_arrows(MAX_AI_ARROWS + 1), full);
}

#[test]
fn the_codes_are_stable() {
    assert_eq!(DomainError::AiCardsFull.code(), "ai_cards_full");
    assert_eq!(DomainError::AiArrowsFull.code(), "ai_arrows_full");
    assert_eq!(
        DomainError::CanvasTextTooLong.code(),
        "canvas_text_too_long"
    );
}
