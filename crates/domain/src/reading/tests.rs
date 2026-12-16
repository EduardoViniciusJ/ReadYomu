use serde_json::{Value, json};

use super::*;

fn settings() -> Value {
    json!({
        "font": "sans",
        "fontSize": 20,
        "lineSpacing": 180,
        "columnWidth": 720,
        "pageTheme": "sepia",
        "pdfZoom": 150
    })
}

/// `settings()` with one field changed, checked.
fn with(field: &str, value: Value) -> Result<ReadingSettings, DomainError> {
    let mut changed = settings();
    changed[field] = value;
    let input: ReadingSettingsInput = serde_json::from_value(changed).unwrap();
    input.try_into()
}

#[test]
fn valid_settings_keep_every_value() {
    let checked = with("font", json!("sans")).unwrap();
    assert_eq!(serde_json::to_value(checked).unwrap(), settings());
}

#[test]
fn default_settings_are_valid() {
    let default = serde_json::to_value(ReadingSettings::default()).unwrap();
    let input: ReadingSettingsInput = serde_json::from_value(default).unwrap();
    assert_eq!(input.try_into(), Ok(ReadingSettings::default()));
}

#[test]
fn numbers_at_the_limits_are_accepted_and_past_them_refused() {
    for (field, least, most) in [
        ("fontSize", 14, 32),
        ("lineSpacing", 120, 220),
        ("columnWidth", 480, 960),
        ("pdfZoom", 50, 400),
    ] {
        for value in [least, most] {
            let checked = serde_json::to_value(with(field, json!(value)).unwrap()).unwrap();
            assert_eq!(checked[field], value, "{field}");
        }
        for value in [least - 1, most + 1, 0, -least, 65_536 + least] {
            let refused = with(field, json!(value));
            assert_eq!(
                refused,
                Err(DomainError::InvalidReadingSettings),
                "{field} {value}"
            );
        }
    }
}

#[test]
fn unknown_fonts_and_themes_are_refused() {
    for (field, value) in [
        ("font", "Serif"),
        ("font", "url(https://example.com)"),
        ("pageTheme", ""),
        ("pageTheme", "black"),
    ] {
        let refused = with(field, json!(value));
        assert_eq!(
            refused,
            Err(DomainError::InvalidReadingSettings),
            "{field} {value}"
        );
    }
}

#[test]
fn reading_them_from_a_file_checks_them_too() {
    let mut saved = settings();
    assert!(serde_json::from_value::<ReadingSettings>(saved.clone()).is_ok());
    saved["fontSize"] = json!(900);
    assert!(serde_json::from_value::<ReadingSettings>(saved).is_err());
}

fn at(segment: u32, offset: u32) -> Location {
    Location { segment, offset }
}

fn before(position: Location, reached: Location) -> Option<Progress> {
    Some(Progress { position, reached })
}

fn seen(start: Location, end: Location, arrival: Arrival) -> Visible {
    Visible {
        start,
        end,
        arrival,
    }
}

#[test]
fn arrivals_are_parsed_exactly() {
    assert_eq!(Arrival::from_tag("reading"), Some(Arrival::Reading));
    assert_eq!(Arrival::from_tag("jump"), Some(Arrival::Jump));
    assert_eq!(Arrival::from_tag("Jump"), None);
}

#[test]
fn reading_in_sequence_moves_the_limit_to_the_end_of_the_screen() {
    let epub = BookFormat::Epub;
    // A new book may open after the cover.
    let opened = seen(at(2, 0), at(2, 500), Arrival::Reading);
    assert_eq!(reached(None, opened, epub), Some(at(2, 500)));
    // The next page, also in the next chapter.
    let next = seen(at(3, 0), at(3, 400), Arrival::Reading);
    let last = before(at(2, 0), at(2, 500));
    assert_eq!(reached(last, next, epub), Some(at(3, 400)));
}

#[test]
fn a_jump_does_not_move_the_limit() {
    let far = seen(at(9, 0), at(9, 500), Arrival::Jump);
    assert_eq!(reached(None, far, BookFormat::Epub), None);
    let last = before(at(2, 0), at(2, 500));
    assert_eq!(reached(last, far, BookFormat::Epub), None);
}

#[test]
fn reading_after_a_jump_counts_only_back_in_what_was_read() {
    let epub = BookFormat::Epub;
    let limit = at(2, 500);
    let after = seen(at(9, 500), at(9, 900), Arrival::Reading);
    assert_eq!(reached(before(at(9, 0), limit), after, epub), None);

    let back = seen(at(2, 500), at(2, 900), Arrival::Reading);
    assert_eq!(
        reached(before(at(2, 100), limit), back, epub),
        Some(at(2, 900))
    );
}

#[test]
fn dragging_the_scroll_bar_of_a_pdf_is_a_jump() {
    let last = before(at(10, 0), at(10, 800));
    let scrolled = |page| seen(at(page, 0), at(page, 800), Arrival::Reading);
    let pdf = BookFormat::Pdf;
    assert_eq!(reached(last, scrolled(12), pdf), Some(at(12, 800)));
    assert_eq!(reached(last, scrolled(13), pdf), None);
    // A short chapter of an EPUB is not a page.
    assert_eq!(
        reached(last, scrolled(13), BookFormat::Epub),
        Some(at(13, 800))
    );
}
