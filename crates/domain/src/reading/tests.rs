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
