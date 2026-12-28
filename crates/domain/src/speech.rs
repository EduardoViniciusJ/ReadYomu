//! How the book is read aloud: the speed and the voice of each language.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::DomainError;

/// Percent of the normal speed.
pub const MIN_SPEECH_RATE: u16 = 50;
pub const MAX_SPEECH_RATE: u16 = 300;
/// Languages with a voice chosen. Together with [`MAX_VOICE_BYTES`], keeps the
/// preferences file within its limit.
pub const MAX_SPEECH_VOICES: usize = 24;
/// The name the system gives a voice, in bytes.
pub const MAX_VOICE_BYTES: usize = 200;

/// What arrives from outside, before the limits are checked.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SpeechSettingsInput {
    pub rate: i64,
    pub voices: BTreeMap<String, String>,
}

/// Always within the limits: the only ways in are `default` and `try_from`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "SpeechSettingsInput")]
pub struct SpeechSettings {
    rate: u16,
    /// Language (`en`, `pt`) to the name of the voice.
    voices: BTreeMap<String, String>,
}

impl Default for SpeechSettings {
    fn default() -> Self {
        Self {
            rate: 100,
            voices: BTreeMap::new(),
        }
    }
}

impl TryFrom<SpeechSettingsInput> for SpeechSettings {
    type Error = DomainError;

    fn try_from(input: SpeechSettingsInput) -> Result<Self, DomainError> {
        let rate = u16::try_from(input.rate)
            .ok()
            .filter(|rate| (MIN_SPEECH_RATE..=MAX_SPEECH_RATE).contains(rate))
            .ok_or(DomainError::InvalidSpeechSettings)?;
        let fits = input.voices.len() <= MAX_SPEECH_VOICES
            && input
                .voices
                .iter()
                .all(|(language, voice)| is_language(language) && is_voice(voice));
        if !fits {
            return Err(DomainError::InvalidSpeechSettings);
        }
        Ok(Self {
            rate,
            voices: input.voices,
        })
    }
}

/// The primary subtag of a language, as the interface sends it (`en`, `fil`).
fn is_language(tag: &str) -> bool {
    (2..=3).contains(&tag.len()) && tag.bytes().all(|byte| byte.is_ascii_lowercase())
}

fn is_voice(name: &str) -> bool {
    !name.is_empty() && name.len() <= MAX_VOICE_BYTES && !name.chars().any(char::is_control)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(rate: i64, voices: &[(&str, &str)]) -> Result<SpeechSettings, DomainError> {
        let voices = voices
            .iter()
            .map(|(language, voice)| (language.to_string(), voice.to_string()))
            .collect();
        SpeechSettings::try_from(SpeechSettingsInput { rate, voices })
    }

    #[test]
    fn normal_speed_and_no_voice_at_first() {
        let settings = serde_json::to_value(SpeechSettings::default()).unwrap();
        assert_eq!(settings, serde_json::json!({ "rate": 100, "voices": {} }));
    }

    #[test]
    fn the_speed_goes_from_half_to_three_times() {
        for rate in [50, 100, 300] {
            assert!(check(rate, &[]).is_ok(), "{rate}");
        }
        for rate in [-1, 0, 49, 301, 65_636, i64::MAX] {
            assert_eq!(
                check(rate, &[]),
                Err(DomainError::InvalidSpeechSettings),
                "{rate}"
            );
        }
    }

    #[test]
    fn a_voice_is_kept_for_each_language() {
        let chosen = [("en", "Voice A (en-US)"), ("pt", "Voz B"), ("fil", "C")];
        let settings = serde_json::to_value(check(100, &chosen).unwrap()).unwrap();
        assert_eq!(settings["voices"]["en"], "Voice A (en-US)");
        assert_eq!(settings["voices"]["pt"], "Voz B");
    }

    #[test]
    fn a_language_is_two_or_three_lowercase_letters() {
        for language in ["", "e", "EN", "en-US", "engl", "e1", "é!"] {
            let refused = check(100, &[(language, "A")]);
            assert_eq!(
                refused,
                Err(DomainError::InvalidSpeechSettings),
                "{language:?}"
            );
        }
    }

    #[test]
    fn a_voice_name_is_short_text_on_one_line() {
        assert!(check(100, &[("en", &"v".repeat(MAX_VOICE_BYTES))]).is_ok());
        let long = "v".repeat(MAX_VOICE_BYTES + 1);
        for voice in ["", long.as_str(), "a\nb", "a\u{0}b"] {
            let refused = check(100, &[("en", voice)]);
            assert_eq!(
                refused,
                Err(DomainError::InvalidSpeechSettings),
                "{voice:?}"
            );
        }
    }

    #[test]
    fn only_a_few_languages_are_kept() {
        let languages: Vec<String> = ('a'..='z').map(|c| format!("e{c}")).collect();
        let chosen: Vec<(&str, &str)> = languages.iter().map(|l| (l.as_str(), "A")).collect();
        assert!(check(100, &chosen[..MAX_SPEECH_VOICES]).is_ok());
        assert!(
            check(100, &chosen[..9]).is_ok(),
            "nine languages with voices"
        );
        let refused = check(100, &chosen[..MAX_SPEECH_VOICES + 1]);
        assert_eq!(refused, Err(DomainError::InvalidSpeechSettings));
    }
}
