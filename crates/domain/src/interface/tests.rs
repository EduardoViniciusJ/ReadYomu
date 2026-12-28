use serde_json::json;

use super::*;
use crate::{
    AiAgent, AppState, ComfortSettings, ReadingSettings, SpeechSettings, UiLanguage, UiTheme,
};

#[test]
fn only_the_five_sizes_of_the_interface_are_accepted() {
    for percent in [90, 100, 110, 125, 150] {
        let scale = UiScale::try_from(percent).unwrap_or_else(|_| panic!("{percent} is refused"));
        assert_eq!(serde_json::to_value(scale).unwrap(), percent);
    }
    for percent in [i64::MIN, -100, 0, 89, 91, 99, 101, 120, 151, 200, 65_636] {
        assert_eq!(
            UiScale::try_from(percent),
            Err(DomainError::InvalidUiScale),
            "{percent}"
        );
    }
}

#[test]
fn the_letter_of_the_terminal_stays_between_10_and_20() {
    for size in [10, 13, 20] {
        let accepted =
            TerminalFontSize::try_from(size).unwrap_or_else(|_| panic!("{size} is refused"));
        assert_eq!(serde_json::to_value(accepted).unwrap(), size);
    }
    for size in [i64::MIN, -13, 0, 9, 21, 65_549] {
        assert_eq!(
            TerminalFontSize::try_from(size),
            Err(DomainError::InvalidTerminalFontSize),
            "{size}"
        );
    }
}

#[test]
fn sections_are_parsed_exactly() {
    for (tag, section) in [
        ("general", PreferencesSection::General),
        ("appearance", PreferencesSection::Appearance),
        ("reading", PreferencesSection::Reading),
        ("voice", PreferencesSection::Voice),
        ("ai", PreferencesSection::Ai),
    ] {
        assert_eq!(PreferencesSection::from_tag(tag), Ok(section), "{tag}");
    }
    for tag in ["", "General", "data", "about", " ai", "all"] {
        assert_eq!(
            PreferencesSection::from_tag(tag),
            Err(DomainError::UnknownSettingsSection),
            "{tag:?}"
        );
    }
}

fn reading(extra: serde_json::Value) -> ReadingSettings {
    let mut value = serde_json::to_value(ReadingSettings::default()).unwrap();
    for (key, changed) in extra.as_object().unwrap() {
        value[key] = changed.clone();
    }
    serde_json::from_value(value).unwrap()
}

/// Everything the settings screen changes, away from its default.
fn changed() -> AppState {
    let speech: SpeechSettings =
        serde_json::from_value(json!({ "rate": 150, "voices": { "en": "A voice" } })).unwrap();
    let comfort: ComfortSettings = serde_json::from_value(json!({
        "ruler": { "enabled": true, "height": 48 },
        "warm": { "mode": "on", "from": 0, "to": 60, "intensity": 40 },
        "rest": { "enabled": true, "minutes": 45 }
    }))
    .unwrap();
    let mut state = AppState::new(UiLanguage::En, UiTheme::Light)
        .with_reading_settings(reading(json!({ "fontSize": 24, "sidePanelWidth": 500 })))
        .with_daily_goal(Some(30))
        .with_check_updates(false)
        .with_speech(speech)
        .with_comfort(comfort);
    state.set_ui_scale(UiScale::try_from(125).unwrap()).unwrap();
    state
        .set_terminal_font_size(TerminalFontSize::try_from(18).unwrap())
        .unwrap();
    state.set_last_ai(AiAgent::Codex).unwrap();
    state
}

/// The fields of the snapshot that `section` changes, with their new values.
fn restored(section: PreferencesSection) -> Vec<(String, serde_json::Value)> {
    let mut state = changed();
    let before = serde_json::to_value(state.snapshot()).unwrap();
    let revision = state.revision();
    state.restore(section).unwrap();
    assert_eq!(state.revision(), revision + 1, "{section:?}: one change");
    let after = serde_json::to_value(state.snapshot()).unwrap();
    after
        .as_object()
        .unwrap()
        .iter()
        .filter(|(key, value)| *key != "revision" && before[key.as_str()] != **value)
        .map(|(key, value)| (key.clone(), value.clone()))
        .collect()
}

fn fresh() -> serde_json::Value {
    serde_json::to_value(AppState::default().snapshot()).unwrap()
}

/// `section` brings back exactly `fields`, and nothing else.
fn assert_restores(section: PreferencesSection, fields: &[&str]) {
    let fresh = fresh();
    let mut expected: Vec<_> = fields
        .iter()
        .map(|field| ((*field).to_owned(), fresh[*field].clone()))
        .collect();
    expected.sort_by(|a, b| a.0.cmp(&b.0));
    let mut got = restored(section);
    got.sort_by(|a, b| a.0.cmp(&b.0));
    assert_eq!(got, expected, "{section:?}");
}

#[test]
fn each_section_restores_only_what_it_shows() {
    assert_restores(
        PreferencesSection::General,
        &["uiLanguage", "checkUpdates", "dailyGoalMinutes"],
    );
    assert_restores(PreferencesSection::Appearance, &["uiTheme", "uiScale"]);
    assert_eq!(fresh()["uiTheme"], "readyomu");
    assert_restores(PreferencesSection::Voice, &["speech"]);
    assert_restores(PreferencesSection::Ai, &["terminalFontSize"]);
}

#[test]
fn restoring_the_reading_keeps_the_width_of_the_side_panel() {
    let mut state = changed();
    state.restore(PreferencesSection::Reading).unwrap();
    let snapshot = state.snapshot();
    assert_eq!(
        snapshot.reading_settings,
        reading(json!({ "sidePanelWidth": 500 }))
    );
    assert_eq!(snapshot.comfort, ComfortSettings::default());
    assert_eq!(snapshot.ui_theme, UiTheme::Light);
}

#[test]
fn restoring_what_is_already_the_default_changes_nothing() {
    let mut state = AppState::default();
    for section in [
        PreferencesSection::General,
        PreferencesSection::Appearance,
        PreferencesSection::Reading,
        PreferencesSection::Voice,
        PreferencesSection::Ai,
    ] {
        state.restore(section).unwrap();
    }
    assert_eq!(state.revision(), 0);
}
