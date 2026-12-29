use serde_json::{Value, json};

use super::*;

fn settings() -> Value {
    json!({
        "font": "sans",
        "fontSize": 20,
        "lineSpacing": 180,
        "columnWidth": 720,
        "pageTheme": "sepia",
        "customColor": "#203a4c",
        "columns": "two",
        "sidePanelWidth": 480,
        "fontWeight": 500,
        "pageMargin": 72,
        "textFlow": "scroll",
        "clickToTurn": false,
        "pdfFit": "width",
        "pdfPages": "two",
        "pdfFlow": "pages",
        "pdfTheme": "dark",
        "pdfKeepImages": false,
        "pdfZoom": 150,
        "speedReadingWpm": 325,
        "lineMode": "three",
        "lineGradient": "earth",
        "lineTrio": ["#aa0000", "#00aa00", "#0000aa"],
        "barsAlwaysVisible": true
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
        ("sidePanelWidth", 280, 2000),
        ("fontWeight", 400, 700),
        ("speedReadingWpm", 100, 600),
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
        ("font", "Book"),
        ("pageTheme", "grey"),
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
fn a_custom_page_color_is_kept_in_small_letters() {
    let checked = with("pageTheme", json!("custom")).unwrap();
    assert_eq!(
        serde_json::to_value(checked).unwrap()["pageTheme"],
        "custom"
    );
    let checked = with("customColor", json!("#A0B1C2")).unwrap();
    assert_eq!(
        serde_json::to_value(checked).unwrap()["customColor"],
        "#a0b1c2"
    );
}

#[test]
fn colors_that_are_not_hex_rrggbb_are_refused() {
    for value in [
        "",
        "#",
        "#fff",
        "#12345",
        "#1234567",
        "#12345g",
        "#12 456",
        "123456",
        "red",
        "#é12345",
        "url(https://example.com)",
        "#123456; color: red",
    ] {
        let refused = with("customColor", json!(value));
        assert_eq!(refused, Err(DomainError::InvalidReadingSettings), "{value}");
    }
    let mut not_text = settings();
    not_text["customColor"] = json!(0x123456);
    assert!(serde_json::from_value::<ReadingSettings>(not_text).is_err());
}

#[test]
fn settings_saved_before_the_custom_color_still_open() {
    let mut saved = settings();
    saved.as_object_mut().unwrap().remove("customColor");
    let opened =
        serde_json::to_value(serde_json::from_value::<ReadingSettings>(saved).unwrap()).unwrap();
    let default = serde_json::to_value(ReadingSettings::default()).unwrap();
    assert_eq!(opened["customColor"], default["customColor"]);
    assert_eq!(opened["fontSize"], 20);
}

#[test]
fn every_column_choice_is_kept() {
    for value in ["one", "two", "auto"] {
        let checked = with("columns", json!(value)).unwrap();
        assert_eq!(serde_json::to_value(checked).unwrap()["columns"], value);
    }
}

#[test]
fn unknown_column_choices_are_refused() {
    for value in [
        json!(""),
        json!("One"),
        json!("three"),
        json!("2"),
        json!(2),
    ] {
        let mut changed = settings();
        changed["columns"] = value.clone();
        let refused = serde_json::from_value::<ReadingSettings>(changed);
        assert!(refused.is_err(), "{value}");
    }
}

#[test]
fn settings_saved_before_the_columns_still_open_in_one_column() {
    let mut saved = settings();
    saved.as_object_mut().unwrap().remove("columns");
    let opened =
        serde_json::to_value(serde_json::from_value::<ReadingSettings>(saved).unwrap()).unwrap();
    assert_eq!(opened["columns"], "one");
    assert_eq!(opened["customColor"], "#203a4c");
}

#[test]
fn settings_saved_before_the_panel_width_still_open_at_the_default_width() {
    let mut saved = settings();
    saved.as_object_mut().unwrap().remove("sidePanelWidth");
    let opened =
        serde_json::to_value(serde_json::from_value::<ReadingSettings>(saved).unwrap()).unwrap();
    assert_eq!(opened["sidePanelWidth"], 360);
    assert_eq!(opened["columns"], "two");
}

#[test]
fn the_panel_width_must_be_a_whole_number_in_range() {
    for value in [json!(1.5), json!("360"), json!(true)] {
        let mut changed = settings();
        changed["sidePanelWidth"] = value.clone();
        let refused = serde_json::from_value::<ReadingSettings>(changed);
        assert!(refused.is_err(), "{value}");
    }
    // `null` is the same as missing, like the other optional fields.
    let mut changed = settings();
    changed["sidePanelWidth"] = json!(null);
    let opened = serde_json::from_value::<ReadingSettings>(changed).unwrap();
    assert_eq!(serde_json::to_value(opened).unwrap()["sidePanelWidth"], 360);
}

/// The choices with a name, and what they are when missing.
const CHOICES: [(&str, &[&str], &str); 7] = [
    ("textFlow", &["pages", "scroll"], "pages"),
    ("pdfFit", &["page", "width", "zoom"], "page"),
    ("pdfPages", &["one", "two", "auto"], "auto"),
    ("pdfFlow", &["scroll", "pages"], "scroll"),
    ("pdfTheme", &["light", "dark"], "light"),
    ("lineMode", &["off", "gradient", "three"], "off"),
    (
        "lineGradient",
        &["blue", "green", "purple", "earth", "teal"],
        "blue",
    ),
];

/// The settings read from a file with one field changed.
fn opened(field: &str, value: Value) -> Result<Value, serde_json::Error> {
    let mut changed = settings();
    changed[field] = value;
    let read = serde_json::from_value::<ReadingSettings>(changed)?;
    Ok(serde_json::to_value(read).unwrap())
}

#[test]
fn the_font_of_the_book_and_the_new_page_themes_are_kept() {
    for (field, value) in [
        ("font", "book"),
        ("pageTheme", "gray"),
        ("pageTheme", "contrast"),
    ] {
        assert_eq!(opened(field, json!(value)).unwrap()[field], value);
    }
}

#[test]
fn every_named_choice_is_kept_and_any_other_refused() {
    for (field, choices, _) in CHOICES {
        for value in choices {
            assert_eq!(opened(field, json!(value)).unwrap()[field], *value);
        }
        for value in [json!(""), json!("Pages"), json!("other"), json!(1)] {
            assert!(opened(field, value.clone()).is_err(), "{field} {value}");
        }
    }
}

#[test]
fn switches_are_kept_and_must_be_true_or_false() {
    for field in ["clickToTurn", "pdfKeepImages"] {
        for value in [true, false] {
            assert_eq!(opened(field, json!(value)).unwrap()[field], value);
        }
        for value in [json!("true"), json!(1)] {
            assert!(opened(field, value.clone()).is_err(), "{field} {value}");
        }
    }
}

#[test]
fn the_page_may_have_no_margin_but_not_a_huge_one() {
    for value in [0, 48, 120] {
        assert_eq!(
            opened("pageMargin", json!(value)).unwrap()["pageMargin"],
            value
        );
    }
    for value in [json!(-1), json!(121), json!(65_536), json!(1.5)] {
        assert!(opened("pageMargin", value.clone()).is_err(), "{value}");
    }
}

#[test]
fn settings_saved_before_the_new_choices_still_open_as_the_book_was_shown() {
    let mut defaults = vec![
        ("fontWeight", json!(400)),
        ("pageMargin", json!(48)),
        ("clickToTurn", json!(true)),
        ("pdfKeepImages", json!(true)),
        ("speedReadingWpm", json!(250)),
        ("lineTrio", json!(["#1d4ed8", "#9a3412", "#15803d"])),
        ("barsAlwaysVisible", json!(false)),
    ];
    defaults.extend(CHOICES.map(|(field, _, default)| (field, json!(default))));
    let mut saved = settings();
    for (field, _) in &defaults {
        saved.as_object_mut().unwrap().remove(*field);
    }
    let read = serde_json::from_value::<ReadingSettings>(saved).unwrap();
    let read = serde_json::to_value(read).unwrap();
    let default = serde_json::to_value(ReadingSettings::default()).unwrap();
    for (field, value) in defaults {
        assert_eq!(read[field], value, "{field}");
        assert_eq!(default[field], value, "default {field}");
        // `null` is the same as missing.
        assert_eq!(opened(field, json!(null)).unwrap()[field], value, "{field}");
    }
    assert_eq!(read["fontSize"], 20);
    assert_eq!(read["pdfZoom"], 150);
}

#[test]
fn the_three_colors_of_the_lines_are_kept_in_order_and_in_small_letters() {
    let trio = json!(["#A0B1C2", "#000000", "#a0b1c2"]);
    assert_eq!(
        opened("lineTrio", trio).unwrap()["lineTrio"],
        json!(["#a0b1c2", "#000000", "#a0b1c2"])
    );
}

#[test]
fn the_lines_take_exactly_three_colors_as_hex_rrggbb() {
    for value in [
        json!([]),
        json!(["#aa0000", "#00aa00"]),
        json!(["#aa0000", "#00aa00", "#0000aa", "#aaaaaa"]),
        json!(["#aa0000", "#00aa00", "blue"]),
        json!(["#aa0000", "#00aa00", "#0000aa; color: red"]),
        json!(["#aa0000", "#00aa00", null]),
        json!("#aa0000"),
    ] {
        assert!(opened("lineTrio", value.clone()).is_err(), "{value}");
    }
}

/// As saved when the lines had only the gradient, turned on or off.
fn saved_with_line_colors(on: Value) -> Value {
    let mut saved = settings();
    for field in ["lineMode", "lineGradient", "lineTrio"] {
        saved.as_object_mut().unwrap().remove(field);
    }
    saved["lineColors"] = on;
    saved
}

#[test]
fn the_gradient_turned_on_before_the_other_modes_stays_on() {
    for (on, mode) in [
        (json!(true), "gradient"),
        (json!(false), "off"),
        (json!(null), "off"),
    ] {
        let read = serde_json::from_value::<ReadingSettings>(saved_with_line_colors(on)).unwrap();
        let read = serde_json::to_value(read).unwrap();
        assert_eq!(read["lineMode"], mode);
        assert_eq!(read["lineGradient"], "blue", "the only colors it had");
        assert_eq!(read["fontSize"], 20, "nothing else is lost");
        assert_eq!(read.get("lineColors"), None, "never saved again");
    }
    let bad = saved_with_line_colors(json!("true"));
    assert!(serde_json::from_value::<ReadingSettings>(bad).is_err());
}

#[test]
fn the_mode_of_the_lines_wins_over_the_old_switch() {
    let mut both = settings();
    both["lineMode"] = json!("off");
    both["lineColors"] = json!(true);
    let read = serde_json::from_value::<ReadingSettings>(both).unwrap();
    assert_eq!(serde_json::to_value(read).unwrap()["lineMode"], "off");
}

#[test]
fn restoring_turns_the_colors_of_the_lines_off_and_brings_the_first_ones_back() {
    let chosen: ReadingSettings = serde_json::from_value(settings()).unwrap();
    let restored = serde_json::to_value(chosen.restored()).unwrap();
    assert_eq!(restored["lineMode"], "off");
    assert_eq!(restored["lineGradient"], "blue");
    assert_eq!(
        restored["lineTrio"],
        json!(["#1d4ed8", "#9a3412", "#15803d"])
    );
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

#[test]
fn restoring_keeps_the_speed_of_the_speed_reading() {
    let chosen: ReadingSettings = serde_json::from_value(settings()).unwrap();
    let restored = serde_json::to_value(chosen.restored()).unwrap();
    assert_eq!(restored["speedReadingWpm"], 325, "no setting shows it");
    assert_eq!(restored["fontSize"], 18);
}
