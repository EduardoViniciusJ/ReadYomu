//! Interface preferences, kept in `preferences.json` in the app data folder.

use std::{
    collections::BTreeSet,
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

use readyomu_domain::{
    AiSettings, AppSnapshot, ComfortSettings, HighlightColor, ReadingSettings, SpeechSettings,
    TerminalFontSize, TranslationSettings, UiLanguage, UiScale, UiTheme,
};
use serde::{Deserialize, Serialize};

/// Far above the real size (under 300 bytes, about 7 KiB with the longest
/// paths of the AI programs); anything larger is not ours.
const MAX_BYTES: u64 = 16 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Preferences {
    pub ui_language: UiLanguage,
    pub ui_theme: UiTheme,
    pub reading_settings: ReadingSettings,
    /// Minutes of reading a day; `None` is off.
    pub daily_goal_minutes: Option<u16>,
    /// The short notice of the terminal was read once.
    pub terminal_notice_seen: bool,
    /// Paths of the AI programs the user gave, and the last one started.
    pub ai: AiSettings,
    /// Ask for a new version when the app opens; on unless the user turned it off.
    pub check_updates: bool,
    /// Speed and voices to read aloud.
    pub speech: SpeechSettings,
    /// Ruler, warm light and reminder to rest.
    pub comfort: ComfortSettings,
    /// The last highlight color used.
    pub marker_color: HighlightColor,
    /// Percent: how large the menus and screens are.
    pub ui_scale: UiScale,
    pub terminal_font_size: TerminalFontSize,
    /// Who translates, and whether the notice about it was accepted.
    pub translation: TranslationSettings,
    /// The ids of the dictionaries the user turned off.
    pub dictionaries_off: BTreeSet<String>,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            ui_language: UiLanguage::default(),
            ui_theme: UiTheme::default(),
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
}

impl From<&AppSnapshot> for Preferences {
    fn from(snapshot: &AppSnapshot) -> Self {
        Self {
            ui_language: snapshot.ui_language,
            ui_theme: snapshot.ui_theme,
            reading_settings: snapshot.reading_settings,
            daily_goal_minutes: snapshot.daily_goal_minutes,
            terminal_notice_seen: snapshot.terminal_notice_seen,
            check_updates: snapshot.check_updates,
            ai: snapshot.ai.clone(),
            speech: snapshot.speech.clone(),
            comfort: snapshot.comfort,
            marker_color: snapshot.marker_color,
            ui_scale: snapshot.ui_scale,
            terminal_font_size: snapshot.terminal_font_size,
            translation: snapshot.translation.clone(),
            dictionaries_off: snapshot.dictionaries_off.clone(),
        }
    }
}

pub struct PreferencesFile(PathBuf);

impl PreferencesFile {
    pub fn in_dir(dir: &Path) -> Self {
        Self(dir.join("preferences.json"))
    }

    /// A missing, oversized or invalid file means the defaults: the app always opens.
    pub fn load(&self) -> Preferences {
        self.read().unwrap_or_default()
    }

    /// Writes a temporary file and renames it over the old one, so a crash in
    /// the middle never leaves a half-written file.
    pub fn save(&self, preferences: &Preferences) -> io::Result<()> {
        if let Some(parent) = self.0.parent() {
            fs::create_dir_all(parent)?;
        }
        let bytes = serde_json::to_vec_pretty(preferences)?;
        let temporary = self.0.with_extension("json.tmp");
        let mut file = File::create(&temporary)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(temporary, &self.0)
    }

    fn read(&self) -> Option<Preferences> {
        let mut bytes = Vec::new();
        let mut limited = File::open(&self.0).ok()?.take(MAX_BYTES + 1);
        limited.read_to_end(&mut bytes).ok()?;
        if bytes.len() as u64 > MAX_BYTES {
            return None;
        }
        serde_json::from_slice(&bytes).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use readyomu_domain::{
        AiAgent, AiPaths, MAX_PROGRAM_PATH, MAX_SPEECH_VOICES, MAX_VOICE_BYTES, TranslatorId,
    };

    fn speech(rate: i64, voices: &[(&str, &str)]) -> SpeechSettings {
        let voices: std::collections::BTreeMap<_, _> = voices.iter().copied().collect();
        serde_json::from_value(serde_json::json!({ "rate": rate, "voices": voices })).unwrap()
    }

    fn scale(percent: u16) -> UiScale {
        serde_json::from_value(percent.into()).unwrap()
    }

    fn letter(size: u16) -> TerminalFontSize {
        serde_json::from_value(size.into()).unwrap()
    }

    /// Folder of one test, inside the system temp folder; removed at the end.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new(test: &str) -> Self {
            let name = format!("readyomu-preferences-{}-{test}", std::process::id());
            let dir = std::env::temp_dir().join(name);
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn comfort() -> ComfortSettings {
        serde_json::from_value(serde_json::json!({
            "ruler": { "enabled": true, "height": 48 },
            "warm": { "mode": "schedule", "from": 1320, "to": 360, "intensity": 40 },
            "rest": { "enabled": true, "minutes": 45 }
        }))
        .unwrap()
    }

    fn changed() -> Preferences {
        Preferences {
            ui_language: UiLanguage::En,
            ui_theme: UiTheme::Light,
            reading_settings: ReadingSettings::default(),
            daily_goal_minutes: Some(20),
            terminal_notice_seen: true,
            check_updates: false,
            ai: AiSettings {
                last: Some(AiAgent::Codex),
                paths: AiPaths {
                    claude: Some("/opt/claude".into()),
                    ..AiPaths::default()
                },
            },
            speech: speech(150, &[("en", "A voice")]),
            ui_scale: scale(125),
            terminal_font_size: letter(18),
            comfort: comfort(),
            marker_color: HighlightColor::Yellow,
            translation: TranslationSettings {
                translator: TranslatorId::Google,
                online_notice_seen: true,
                hover: false,
                target: None,
            },
            dictionaries_off: ["en-pt".to_owned()].into(),
        }
    }

    fn load_text(dir: &TempDir, text: &str) -> Preferences {
        fs::write(dir.0.join("preferences.json"), text).unwrap();
        PreferencesFile::in_dir(&dir.0).load()
    }

    #[test]
    fn saves_and_reads_back() {
        let dir = TempDir::new("round-trip");
        // The app data folder does not exist on the first run.
        let file = PreferencesFile::in_dir(&dir.0.join("new"));
        file.save(&Preferences::default()).unwrap();
        file.save(&changed()).unwrap();
        assert_eq!(file.load(), changed());
        let files = fs::read_dir(dir.0.join("new")).unwrap().count();
        assert_eq!(files, 1, "no temporary file left behind");
    }

    #[test]
    fn file_format_is_stable() {
        let dir = TempDir::new("format");
        PreferencesFile::in_dir(&dir.0).save(&changed()).unwrap();
        let text = fs::read_to_string(dir.0.join("preferences.json")).unwrap();
        let json: serde_json::Value = serde_json::from_str(&text).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "ui_language": "en",
                "ui_theme": "light",
                "daily_goal_minutes": 20,
                "terminal_notice_seen": true,
                "check_updates": false,
                "ui_scale": 125,
                "terminal_font_size": 18,
                "marker_color": "yellow",
                "translation": { "translator": "google", "onlineNoticeSeen": true, "hover": false },
                "dictionaries_off": ["en-pt"],
                "speech": { "rate": 150, "voices": { "en": "A voice" } },
                "comfort": {
                    "ruler": { "enabled": true, "height": 48 },
                    "warm": { "mode": "schedule", "from": 1320, "to": 360, "intensity": 40 },
                    "rest": { "enabled": true, "minutes": 45 }
                },
                "ai": {
                    "last": "codex",
                    "paths": { "claude": "/opt/claude", "codex": null, "opencode": null }
                },
                "reading_settings": {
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
    }

    #[test]
    fn a_file_without_the_choice_keeps_checking_for_updates() {
        let dir = TempDir::new("old-file");
        let loaded = load_text(&dir, r#"{ "ui_language": "en", "ui_theme": "light" }"#);
        assert!(loaded.check_updates);
        assert!(Preferences::default().check_updates);
    }

    #[test]
    fn a_file_without_comfort_settings_has_everything_off() {
        let dir = TempDir::new("before-comfort");
        let loaded = load_text(&dir, r#"{ "ui_language": "en", "ui_theme": "light" }"#);
        assert_eq!(loaded.ui_language, UiLanguage::En);
        assert_eq!(loaded.comfort, ComfortSettings::default());
    }

    #[test]
    fn the_theme_of_the_system_is_kept_as_such_and_with_the_rest() {
        let dir = TempDir::new("system-theme");
        let text = r#"{ "ui_language": "en", "ui_theme": "system", "daily_goal_minutes": 20 }"#;
        let loaded = load_text(&dir, text);
        assert_eq!(serde_json::to_value(loaded.ui_theme).unwrap(), "system");
        assert_eq!(loaded.ui_language, UiLanguage::En);
        assert_eq!(loaded.daily_goal_minutes, Some(20));
    }

    #[test]
    fn who_chose_a_theme_keeps_it_and_who_did_not_gets_the_one_of_the_brand() {
        let dir = TempDir::new("chosen-theme");
        for theme in ["dark", "light", "blue", "system", "readyomu"] {
            let text = format!(r#"{{ "ui_language": "en", "ui_theme": "{theme}" }}"#);
            let loaded = load_text(&dir, &text);
            assert_eq!(serde_json::to_value(loaded.ui_theme).unwrap(), theme);
            assert_eq!(loaded.ui_language, UiLanguage::En);
        }
        let loaded = load_text(&dir, r#"{ "ui_language": "en" }"#);
        assert_eq!(serde_json::to_value(loaded.ui_theme).unwrap(), "readyomu");
        assert_eq!(loaded.ui_language, UiLanguage::En);
    }

    #[test]
    fn a_file_without_the_new_sizes_keeps_the_rest() {
        let dir = TempDir::new("before-sizes");
        let loaded = load_text(&dir, r#"{ "ui_language": "en", "ui_theme": "light" }"#);
        assert_eq!(loaded.ui_theme, UiTheme::Light);
        assert_eq!(loaded.ui_scale, scale(100));
        assert_eq!(loaded.terminal_font_size, letter(13));
    }

    #[test]
    fn saved_sizes_are_read_back() {
        let dir = TempDir::new("sizes");
        let loaded = load_text(&dir, r#"{ "ui_scale": 150, "terminal_font_size": 20 }"#);
        assert_eq!(u16::from(loaded.ui_scale), 150);
        assert_eq!(u16::from(loaded.terminal_font_size), 20);
    }

    #[test]
    fn missing_file_uses_the_defaults() {
        let dir = TempDir::new("missing");
        let loaded = PreferencesFile::in_dir(&dir.0).load();
        assert_eq!(loaded, Preferences::default());
    }

    #[test]
    fn missing_field_uses_its_default() {
        let dir = TempDir::new("partial");
        let loaded = load_text(&dir, r#"{ "ui_theme": "light" }"#);
        assert_eq!(loaded.ui_language, UiLanguage::PtBr);
        assert_eq!(loaded.ui_theme, UiTheme::Light);
    }

    #[test]
    fn reading_settings_saved_before_the_custom_color_still_open() {
        let dir = TempDir::new("before-custom-color");
        let old = r#"{ "ui_language": "en", "reading_settings": {
            "font": "sans", "fontSize": 24, "lineSpacing": 160,
            "columnWidth": 680, "pageTheme": "dark", "pdfZoom": 100 } }"#;
        let loaded = load_text(&dir, old);
        assert_eq!(loaded.ui_language, UiLanguage::En);
        let settings = serde_json::to_value(loaded.reading_settings).unwrap();
        assert_eq!(settings["fontSize"], 24);
        assert_eq!(settings["pageTheme"], "dark");
        assert_eq!(settings["customColor"], "#dbe7f0");
        assert_eq!(settings["columns"], "one");
        assert_eq!(settings["sidePanelWidth"], 360);
        assert_eq!(settings["fontWeight"], 400);
        assert_eq!(settings["pdfFit"], "page");
    }

    #[test]
    fn invalid_content_uses_the_defaults() {
        let dir = TempDir::new("invalid");
        let invalid = [
            "",
            "{",
            "null",
            r#"{ "ui_language": "xx", "ui_theme": "light" }"#,
            r#"{ "ui_language": "en", "ui_theme": 1 }"#,
            r#"{ "ui_language": "en", "ui_theme": "Blue" }"#,
            r#"{ "ui_language": "en", "reading_settings": { "fontSize": 900 } }"#,
            r##"{ "ui_language": "en", "reading_settings": { "font": "serif", "fontSize": 18, "lineSpacing": 160, "columnWidth": 680, "pageTheme": "custom", "customColor": "#zzzzzz", "pdfZoom": 100 } }"##,
            r#"{ "ui_language": "en", "reading_settings": { "font": "serif", "fontSize": 18, "lineSpacing": 160, "columnWidth": 680, "pageTheme": "light", "columns": "three", "pdfZoom": 100 } }"#,
            r#"{ "ui_language": "en", "reading_settings": { "font": "serif", "fontSize": 18, "lineSpacing": 160, "columnWidth": 680, "pageTheme": "light", "sidePanelWidth": 100, "pdfZoom": 100 } }"#,
            r#"{ "ui_language": "en", "reading_settings": { "font": "serif", "fontSize": 18, "lineSpacing": 160, "columnWidth": 680, "pageTheme": "light", "pdfFit": "height", "pdfZoom": 100 } }"#,
            r#"{ "ui_language": "en", "ui_theme": "light", "extra": true }"#,
            r#"{ "ui_language": "en", "ui_scale": 120 }"#,
            r#"{ "ui_language": "en", "ui_scale": "125" }"#,
            r#"{ "ui_language": "en", "terminal_font_size": 9 }"#,
            r#"{ "ui_language": "en", "comfort": { "ruler": { "enabled": true, "height": 900 }, "warm": { "mode": "off", "from": 0, "to": 0, "intensity": 30 }, "rest": { "enabled": false, "minutes": 25 } } }"#,
        ];
        for text in invalid {
            assert_eq!(load_text(&dir, text), Preferences::default(), "{text}");
        }
    }

    #[test]
    fn oversized_file_uses_the_defaults() {
        let dir = TempDir::new("oversized");
        let valid = r#"{ "ui_language": "en", "ui_theme": "light", "daily_goal_minutes": 20, "terminal_notice_seen": true, "check_updates": false, "ui_scale": 125, "terminal_font_size": 18, "translation": { "translator": "google", "onlineNoticeSeen": true, "hover": false }, "dictionaries_off": ["en-pt"], "ai": { "last": "codex", "paths": { "claude": "/opt/claude" } }, "speech": { "rate": 150, "voices": { "en": "A voice" } }, "comfort": { "ruler": { "enabled": true, "height": 48 }, "warm": { "mode": "schedule", "from": 1320, "to": 360, "intensity": 40 }, "rest": { "enabled": true, "minutes": 45 } } }"#;
        let padded = |size: u64| format!("{valid:<width$}", width = size as usize);
        assert_eq!(load_text(&dir, &padded(MAX_BYTES)), changed());
        assert_eq!(
            load_text(&dir, &padded(MAX_BYTES + 1)),
            Preferences::default()
        );
    }

    #[test]
    fn the_longest_program_paths_still_fit() {
        let dir = TempDir::new("long-paths");
        let long = format!(r"C:\{}.exe", "\\a".repeat((MAX_PROGRAM_PATH - 7) / 2));
        assert!(long.len() <= MAX_PROGRAM_PATH);
        let mut preferences = changed();
        preferences.ai.paths = AiPaths {
            claude: Some(long.clone()),
            codex: Some(long.clone()),
            opencode: Some(long),
        };
        // And the longest names of voices, for as many languages as are kept.
        let voice = "v".repeat(MAX_VOICE_BYTES);
        let languages: Vec<String> = ('a'..='z')
            .take(MAX_SPEECH_VOICES)
            .map(|c| format!("e{c}"))
            .collect();
        let voices: Vec<(&str, &str)> = languages
            .iter()
            .map(|l| (l.as_str(), voice.as_str()))
            .collect();
        preferences.speech = speech(300, &voices);
        let file = PreferencesFile::in_dir(&dir.0);
        file.save(&preferences).unwrap();
        assert_eq!(file.load(), preferences);
    }

    #[test]
    fn save_failure_is_reported() {
        let dir = TempDir::new("failure");
        let blocker = dir.0.join("file");
        fs::write(&blocker, "").unwrap();
        let result = PreferencesFile::in_dir(&blocker).save(&changed());
        assert!(result.is_err());
    }
}
