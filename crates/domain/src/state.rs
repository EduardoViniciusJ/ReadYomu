use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

mod dictionaries;
mod marker;
mod restore;

use crate::{
    AiAgent, AiSettings, ComfortSettings, DomainError, HighlightColor, ReadingSettings,
    SpeechSettings, TerminalFontSize, TranslationSettings, TranslatorId, UiScale,
    check_language_tag, check_program_name, check_program_path,
};

/// Languages the interface is available in. The wire format is the language tag.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum UiLanguage {
    #[default]
    #[serde(rename = "pt-BR")]
    PtBr,
    #[serde(rename = "en")]
    En,
}

impl UiLanguage {
    /// The language tag, as on the wire.
    pub const fn tag(self) -> &'static str {
        match self {
            Self::PtBr => "pt-BR",
            Self::En => "en",
        }
    }

    /// Tags are matched exactly: `pt-br` is not `pt-BR`.
    pub fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "pt-BR" => Ok(Self::PtBr),
            "en" => Ok(Self::En),
            _ => Err(DomainError::UnsupportedLanguage),
        }
    }
}

/// Colors of the interface. The wire format is the lowercase name.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UiTheme {
    /// The colors of the brand, over navy.
    #[default]
    ReadYomu,
    Dark,
    Light,
    /// Dark too, with blue greys.
    Blue,
    /// Light or dark, as the system is at each moment.
    System,
}

impl UiTheme {
    pub fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "readyomu" => Ok(Self::ReadYomu),
            "dark" => Ok(Self::Dark),
            "light" => Ok(Self::Light),
            "blue" => Ok(Self::Blue),
            "system" => Ok(Self::System),
            _ => Err(DomainError::UnsupportedTheme),
        }
    }
}

/// Copy of the state sent to the interface, which only displays it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub revision: u32,
    pub ui_language: UiLanguage,
    pub ui_theme: UiTheme,
    pub reading_settings: ReadingSettings,
    /// Minutes of reading a day; `None` is off.
    pub daily_goal_minutes: Option<u16>,
    /// The short notice of the terminal was read once.
    pub terminal_notice_seen: bool,
    /// Ask for a new version when the app opens.
    pub check_updates: bool,
    /// The AI programs: paths the user gave and the last one started.
    pub ai: AiSettings,
    /// Speed and voices to read aloud.
    pub speech: SpeechSettings,
    /// Ruler, warm light and reminder to rest.
    pub comfort: ComfortSettings,
    pub marker_color: HighlightColor,
    /// Percent: how large the menus and screens are.
    pub ui_scale: UiScale,
    pub terminal_font_size: TerminalFontSize,
    /// Who translates, and whether the user knows that the text may leave the computer.
    pub translation: TranslationSettings,
    /// The ids of the dictionaries that do not answer.
    pub dictionaries_off: BTreeSet<String>,
}

/// Single source of truth of the session. Every real change bumps `revision`.
#[derive(Debug, Clone, PartialEq)]
pub struct AppState {
    revision: u32,
    ui_language: UiLanguage,
    ui_theme: UiTheme,
    reading_settings: ReadingSettings,
    daily_goal_minutes: Option<u16>,
    terminal_notice_seen: bool,
    ai: AiSettings,
    check_updates: bool,
    speech: SpeechSettings,
    comfort: ComfortSettings,
    marker_color: HighlightColor,
    ui_scale: UiScale,
    terminal_font_size: TerminalFontSize,
    translation: TranslationSettings,
    dictionaries_off: BTreeSet<String>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new(UiLanguage::default(), UiTheme::default())
    }
}

impl AppState {
    /// Initial state with the saved preferences, at revision zero.
    pub fn new(ui_language: UiLanguage, ui_theme: UiTheme) -> Self {
        Self {
            revision: 0,
            ui_language,
            ui_theme,
            reading_settings: ReadingSettings::default(),
            daily_goal_minutes: None,
            terminal_notice_seen: false,
            check_updates: true,
            ai: AiSettings::default(),
            speech: SpeechSettings::default(),
            comfort: ComfortSettings::default(),
            marker_color: HighlightColor::default(),
            ui_scale: UiScale::default(),
            terminal_font_size: TerminalFontSize::default(),
            translation: TranslationSettings::default(),
            dictionaries_off: BTreeSet::new(),
        }
    }

    /// The same state with the saved comfort settings.
    pub fn with_comfort(mut self, settings: ComfortSettings) -> Self {
        self.comfort = settings;
        self
    }

    /// The same state with the saved speed and voices.
    pub fn with_speech(mut self, settings: SpeechSettings) -> Self {
        self.speech = settings;
        self
    }

    /// The same state with the saved reading settings.
    pub fn with_reading_settings(mut self, settings: ReadingSettings) -> Self {
        self.reading_settings = settings;
        self
    }

    /// The same state with the saved daily goal.
    pub fn with_daily_goal(mut self, minutes: Option<u16>) -> Self {
        self.daily_goal_minutes = minutes;
        self
    }

    /// The same state, remembering whether the terminal notice was read.
    pub fn with_terminal_notice_seen(mut self, seen: bool) -> Self {
        self.terminal_notice_seen = seen;
        self
    }

    /// The same state, remembering whether the app asks for updates when it opens.
    pub fn with_check_updates(mut self, enabled: bool) -> Self {
        self.check_updates = enabled;
        self
    }

    /// The same state with the saved AI settings, without the paths that are no
    /// longer valid.
    pub fn with_ai(mut self, saved: AiSettings, windows: bool) -> Self {
        self.ai = saved.checked(windows);
        self
    }

    /// The same state with the saved size of the interface.
    pub fn with_ui_scale(mut self, scale: UiScale) -> Self {
        self.ui_scale = scale;
        self
    }

    /// The same state with the saved letter of the terminal.
    pub fn with_terminal_font_size(mut self, size: TerminalFontSize) -> Self {
        self.terminal_font_size = size;
        self
    }

    /// The saved choice; an online one without the notice goes back to offline.
    pub fn with_translation(self, saved: TranslationSettings) -> Self {
        Self {
            translation: saved.checked(),
            ..self
        }
    }

    pub fn revision(&self) -> u32 {
        self.revision
    }

    pub fn snapshot(&self) -> AppSnapshot {
        AppSnapshot {
            revision: self.revision,
            ui_language: self.ui_language,
            ui_theme: self.ui_theme,
            reading_settings: self.reading_settings,
            daily_goal_minutes: self.daily_goal_minutes,
            terminal_notice_seen: self.terminal_notice_seen,
            check_updates: self.check_updates,
            ai: self.ai.clone(),
            speech: self.speech.clone(),
            comfort: self.comfort,
            marker_color: self.marker_color,
            ui_scale: self.ui_scale,
            terminal_font_size: self.terminal_font_size,
            translation: self.translation.clone(),
            dictionaries_off: self.dictionaries_off.clone(),
        }
    }

    pub fn set_ui_language(&mut self, language: UiLanguage) -> Result<(), DomainError> {
        if language != self.ui_language {
            self.advance()?;
            self.ui_language = language;
        }
        Ok(())
    }

    pub fn set_ui_theme(&mut self, theme: UiTheme) -> Result<(), DomainError> {
        if theme != self.ui_theme {
            self.advance()?;
            self.ui_theme = theme;
        }
        Ok(())
    }

    pub fn set_reading_settings(&mut self, settings: ReadingSettings) -> Result<(), DomainError> {
        if settings != self.reading_settings {
            self.advance()?;
            self.reading_settings = settings;
        }
        Ok(())
    }

    /// Replaces the speed and the voices at once.
    pub fn set_speech(&mut self, settings: SpeechSettings) -> Result<(), DomainError> {
        if settings != self.speech {
            self.advance()?;
            self.speech = settings;
        }
        Ok(())
    }

    /// Replaces the three comfort settings at once.
    pub fn set_comfort(&mut self, settings: ComfortSettings) -> Result<(), DomainError> {
        if settings != self.comfort {
            self.advance()?;
            self.comfort = settings;
        }
        Ok(())
    }

    pub fn set_ui_scale(&mut self, scale: UiScale) -> Result<(), DomainError> {
        if scale != self.ui_scale {
            self.advance()?;
            self.ui_scale = scale;
        }
        Ok(())
    }

    pub fn set_terminal_font_size(&mut self, size: TerminalFontSize) -> Result<(), DomainError> {
        if size != self.terminal_font_size {
            self.advance()?;
            self.terminal_font_size = size;
        }
        Ok(())
    }

    /// `None` follows the language of the menus.
    pub fn set_translation_target(&mut self, target: Option<String>) -> Result<(), DomainError> {
        if let Some(tag) = &target {
            check_language_tag(tag)?;
        }
        if self.translation.target != target {
            self.advance()?;
            self.translation.target = target;
        }
        Ok(())
    }

    /// Turns the balloon that opens where the mouse rests on or off.
    pub fn set_translation_hover(&mut self, on: bool) -> Result<(), DomainError> {
        if self.translation.hover != on {
            self.advance()?;
            self.translation.hover = on;
        }
        Ok(())
    }

    /// `accepts_online` says that the user read, now, that the text leaves the computer.
    pub fn choose_translator(
        &mut self,
        translator: TranslatorId,
        accepts_online: bool,
    ) -> Result<(), DomainError> {
        let next = self
            .translation
            .clone()
            .choosing(translator, accepts_online)?;
        if next != self.translation {
            self.advance()?;
            self.translation = next;
        }
        Ok(())
    }

    pub fn set_daily_goal(&mut self, minutes: Option<u16>) -> Result<(), DomainError> {
        if minutes != self.daily_goal_minutes {
            self.advance()?;
            self.daily_goal_minutes = minutes;
        }
        Ok(())
    }

    /// The user read the terminal notice: it does not show again.
    pub fn dismiss_terminal_notice(&mut self) -> Result<(), DomainError> {
        if !self.terminal_notice_seen {
            self.advance()?;
            self.terminal_notice_seen = true;
        }
        Ok(())
    }

    pub fn set_check_updates(&mut self, enabled: bool) -> Result<(), DomainError> {
        if enabled != self.check_updates {
            self.advance()?;
            self.check_updates = enabled;
        }
        Ok(())
    }

    /// Where the program of `agent` is, when it is not on the PATH. `None` goes
    /// back to the PATH.
    pub fn set_ai_path(
        &mut self,
        agent: AiAgent,
        path: Option<String>,
        windows: bool,
    ) -> Result<(), DomainError> {
        if let Some(path) = &path {
            check_program_path(path, windows)?;
            check_program_name(agent, path, windows)?;
        }
        if self.ai.paths.get(agent) != path.as_deref() {
            self.advance()?;
            self.ai.paths.set(agent, path);
        }
        Ok(())
    }

    /// The program the user started last, shown first next time.
    pub fn set_last_ai(&mut self, agent: AiAgent) -> Result<(), DomainError> {
        if self.ai.last != Some(agent) {
            self.advance()?;
            self.ai.last = Some(agent);
        }
        Ok(())
    }

    fn advance(&mut self) -> Result<(), DomainError> {
        self.revision = self
            .revision
            .checked_add(1)
            .ok_or(DomainError::RevisionExhausted)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_at_revision_zero_in_portuguese() {
        let snapshot = AppState::default().snapshot();
        assert_eq!(snapshot.revision, 0);
        assert_eq!(snapshot.ui_language, UiLanguage::PtBr);
    }

    #[test]
    fn changing_the_language_bumps_the_revision_by_one() {
        let mut state = AppState::default();
        state.set_ui_language(UiLanguage::En).unwrap();
        assert_eq!(state.revision(), 1);
        assert_eq!(state.snapshot().ui_language, UiLanguage::En);
    }

    #[test]
    fn repeating_the_language_keeps_the_revision() {
        let mut state = AppState::default();
        state.set_ui_language(UiLanguage::En).unwrap();
        state.set_ui_language(UiLanguage::En).unwrap();
        assert_eq!(state.revision(), 1);
    }

    #[test]
    fn changing_the_theme_bumps_the_revision_by_one() {
        let mut state = AppState::default();
        state.set_ui_theme(UiTheme::Light).unwrap();
        assert_eq!(state.revision(), 1);
        assert_eq!(state.snapshot().ui_theme, UiTheme::Light);
    }

    #[test]
    fn repeating_the_theme_keeps_the_revision() {
        let mut state = AppState::default();
        state.set_ui_theme(UiTheme::Light).unwrap();
        state.set_ui_theme(UiTheme::Light).unwrap();
        assert_eq!(state.revision(), 1);
    }

    #[test]
    fn theme_tags_are_parsed_exactly() {
        assert_eq!(UiTheme::from_tag("dark"), Ok(UiTheme::Dark));
        assert_eq!(UiTheme::from_tag("light"), Ok(UiTheme::Light));
        for tag in [
            "", "Dark", "sepia", " light", "Blue", "blue ", "System", "auto", "ReadYomu", "navy",
        ] {
            assert_eq!(
                UiTheme::from_tag(tag),
                Err(DomainError::UnsupportedTheme),
                "{tag:?}"
            );
        }
    }

    #[test]
    fn every_theme_keeps_its_tag_on_the_wire() {
        for tag in ["readyomu", "light", "dark", "blue", "system"] {
            let theme = UiTheme::from_tag(tag).unwrap_or_else(|_| panic!("{tag} is refused"));
            assert_eq!(serde_json::to_value(theme).unwrap(), tag);
            assert_eq!(
                serde_json::from_value::<UiTheme>(tag.into()).unwrap(),
                theme
            );
        }
    }

    #[test]
    fn a_new_user_starts_with_the_theme_of_the_brand() {
        assert_eq!(
            serde_json::to_value(UiTheme::default()).unwrap(),
            "readyomu"
        );
    }

    #[test]
    fn restored_preferences_start_at_revision_zero() {
        let snapshot = AppState::new(UiLanguage::En, UiTheme::Light)
            .with_daily_goal(Some(20))
            .snapshot();
        assert_eq!(snapshot.revision, 0);
        assert_eq!(snapshot.ui_language, UiLanguage::En);
        assert_eq!(snapshot.ui_theme, UiTheme::Light);
        assert_eq!(snapshot.daily_goal_minutes, Some(20));
    }

    #[test]
    fn only_a_new_goal_bumps_the_revision() {
        let mut state = AppState::default();
        assert_eq!(state.snapshot().daily_goal_minutes, None, "off by default");
        for goal in [Some(15), Some(15), None, None] {
            state.set_daily_goal(goal).unwrap();
            assert_eq!(state.snapshot().daily_goal_minutes, goal);
        }
        assert_eq!(state.revision(), 2);
    }

    #[test]
    fn reading_aloud_settings_change_the_revision_only_when_they_change() {
        let mut state = AppState::default();
        let faster: SpeechSettings = serde_json::from_str(r#"{"rate":150,"voices":{}}"#).unwrap();
        state.set_speech(faster.clone()).unwrap();
        state.set_speech(faster.clone()).unwrap();
        assert_eq!(state.revision(), 1);
        assert_eq!(state.snapshot().speech, faster);
    }

    fn with_ruler() -> ComfortSettings {
        let settings = serde_json::json!({
            "ruler": { "enabled": true, "height": 48 },
            "warm": { "mode": "on", "from": 1200, "to": 420, "intensity": 30 },
            "rest": { "enabled": false, "minutes": 25 }
        });
        serde_json::from_value(settings).unwrap()
    }

    #[test]
    fn comfort_settings_change_the_revision_only_when_they_change() {
        let mut state = AppState::default();
        state.set_comfort(ComfortSettings::default()).unwrap();
        assert_eq!(state.revision(), 0);
        for _ in 0..2 {
            state.set_comfort(with_ruler()).unwrap();
            assert_eq!(state.revision(), 1);
            assert_eq!(state.snapshot().comfort, with_ruler());
        }
    }

    #[test]
    fn restored_comfort_settings_start_at_revision_zero() {
        let state = AppState::default().with_comfort(with_ruler());
        assert_eq!(state.revision(), 0);
        assert_eq!(state.snapshot().comfort, with_ruler());
    }

    #[test]
    fn terminal_notice_shows_until_dismissed_once() {
        let mut state = AppState::default();
        assert!(!state.snapshot().terminal_notice_seen, "shown at first");
        state.dismiss_terminal_notice().unwrap();
        state.dismiss_terminal_notice().unwrap();
        assert!(state.snapshot().terminal_notice_seen);
        assert_eq!(state.revision(), 1);
    }

    #[test]
    fn restored_terminal_notice_starts_at_revision_zero() {
        let snapshot = AppState::default()
            .with_terminal_notice_seen(true)
            .snapshot();
        assert!(snapshot.terminal_notice_seen);
        assert_eq!(snapshot.revision, 0);
    }

    #[test]
    fn updates_are_checked_by_default() {
        let state = AppState::default();
        assert!(state.snapshot().check_updates);
        assert_eq!(state.revision(), 0);
    }

    #[test]
    fn the_check_can_be_turned_off_and_on() {
        let mut state = AppState::default();
        for enabled in [false, false, true, true] {
            state.set_check_updates(enabled).unwrap();
            assert_eq!(state.snapshot().check_updates, enabled);
        }
        assert_eq!(state.revision(), 2, "only real changes count");
    }

    #[test]
    fn a_restored_choice_starts_at_revision_zero() {
        let snapshot = AppState::default().with_check_updates(false).snapshot();
        assert!(!snapshot.check_updates);
        assert_eq!(snapshot.revision, 0);
    }

    fn larger_text() -> ReadingSettings {
        let settings = serde_json::json!({
            "font": "serif", "fontSize": 24, "lineSpacing": 160,
            "columnWidth": 680, "pageTheme": "light", "pdfZoom": 100
        });
        serde_json::from_value(settings).unwrap()
    }

    #[test]
    fn only_a_real_change_of_the_reading_settings_bumps_the_revision() {
        let mut state = AppState::default();
        state
            .set_reading_settings(ReadingSettings::default())
            .unwrap();
        assert_eq!(state.revision(), 0);
        for _ in 0..2 {
            state.set_reading_settings(larger_text()).unwrap();
            assert_eq!(state.revision(), 1);
            assert_eq!(state.snapshot().reading_settings, larger_text());
        }
    }

    #[test]
    fn restored_reading_settings_start_at_revision_zero() {
        let state = AppState::default().with_reading_settings(larger_text());
        assert_eq!(state.revision(), 0);
        assert_eq!(state.snapshot().reading_settings, larger_text());
    }

    #[test]
    fn exhausted_revision_is_an_error_and_changes_nothing() {
        let mut state = AppState {
            revision: u32::MAX,
            ..AppState::default()
        };
        let before = state.snapshot();
        assert_eq!(
            state.set_ui_language(UiLanguage::En),
            Err(DomainError::RevisionExhausted)
        );
        assert_eq!(state.snapshot(), before);
    }

    #[test]
    fn language_tags_are_parsed_exactly() {
        assert_eq!(UiLanguage::from_tag("pt-BR"), Ok(UiLanguage::PtBr));
        assert_eq!(UiLanguage::from_tag("en"), Ok(UiLanguage::En));
        for tag in ["", "pt-br", "EN", "fr", " en"] {
            assert_eq!(
                UiLanguage::from_tag(tag),
                Err(DomainError::UnsupportedLanguage),
                "{tag:?}"
            );
        }
    }

    #[test]
    fn snapshot_wire_format_is_stable() {
        let json = serde_json::to_value(AppState::default().snapshot()).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "revision": 0,
                "uiLanguage": "pt-BR",
                "uiTheme": "readyomu",
                "dailyGoalMinutes": null,
                "terminalNoticeSeen": false,
                "checkUpdates": true,
                "uiScale": 100,
                "terminalFontSize": 13,
                "markerColor": "yellow",
                "translation": { "translator": "offline", "onlineNoticeSeen": false, "hover": true },
                "dictionariesOff": [],
                "speech": { "rate": 100, "voices": {} },
                "comfort": {
                    "ruler": { "enabled": false, "height": 40 },
                    "warm": { "mode": "off", "from": 1200, "to": 420, "intensity": 30 },
                    "rest": { "enabled": false, "minutes": 25 }
                },
                "ai": {
                    "last": null,
                    "paths": { "claude": null, "codex": null, "opencode": null }
                },
                "readingSettings": {
                    "font": "serif",
                    "fontSize": 18,
                    "lineSpacing": 160,
                    "columnWidth": 680,
                    "pageTheme": "light",
                    "customColor": "#dbe7f0",
                    "columns": "one",
                    "sidePanelWidth": 360,
                    "fontWeight": 400,
                    "pageMargin": 48,
                    "textFlow": "pages",
                    "clickToTurn": true,
                    "pdfFit": "page",
                    "pdfPages": "auto",
                    "pdfFlow": "scroll",
                    "pdfTheme": "light",
                    "pdfKeepImages": true,
                    "pdfZoom": 100,
                    "speedReadingWpm": 250,
                    "lineMode": "off",
                    "lineGradient": "blue",
                    "lineTrio": ["#1d4ed8", "#9a3412", "#15803d"],
                    "barsAlwaysVisible": false
                }
            })
        );
        assert_eq!(serde_json::to_value(UiLanguage::En).unwrap(), "en");
        assert_eq!(serde_json::to_value(UiTheme::Light).unwrap(), "light");
    }
}
