//! The translators the user can choose.

use serde::{Deserialize, Serialize};

use crate::DomainError;

/// Longest text translated at once, in characters: far beyond a sentence.
pub const MAX_TRANSLATION_CHARS: usize = 1000;

const MAX_LANGUAGE_TAG: usize = 35;

/// The wire format is the lowercase name.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TranslatorId {
    /// On the computer: the text never leaves it.
    #[default]
    Offline,
    Google,
    Bing,
}

/// What the user chose about the translation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct TranslationSettings {
    pub translator: TranslatorId,
    /// The user was told that the text leaves the computer, and accepted.
    pub online_notice_seen: bool,
    /// The balloon opens where the mouse rests; on unless the user turned it off.
    pub hover: bool,
    /// The language to translate to; without one, the one of the menus.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
}

impl Default for TranslationSettings {
    fn default() -> Self {
        Self {
            translator: TranslatorId::default(),
            online_notice_seen: false,
            hover: true,
            target: None,
        }
    }
}

impl TranslationSettings {
    /// With `translator` instead. An online one needs the notice accepted, now or before.
    pub(crate) fn choosing(
        self,
        translator: TranslatorId,
        accepts_online: bool,
    ) -> Result<Self, DomainError> {
        let online = translator != TranslatorId::Offline;
        if online && !accepts_online && !self.online_notice_seen {
            return Err(DomainError::OnlineNoticeNeeded);
        }
        Ok(Self {
            translator,
            online_notice_seen: self.online_notice_seen || online,
            ..self
        })
    }

    /// What a file edited by hand may say: never online without the notice.
    pub(crate) fn checked(mut self) -> Self {
        let tag = |target: &String| check_language_tag(target).is_ok();
        self.target = self.target.filter(tag);
        self.clone()
            .choosing(self.translator, false)
            .unwrap_or_else(|_| self.restored())
    }

    /// Back to the offline one. The notice was read, and the balloon is turned on and off
    /// while reading: neither changes.
    pub(crate) fn restored(self) -> Self {
        Self {
            translator: TranslatorId::default(),
            target: None,
            ..self
        }
    }
}

/// A text the interface asks to translate, without the spaces around it.
pub fn check_translation_text(text: &str) -> Result<&str, DomainError> {
    let text = text.trim();
    if text.is_empty() {
        return Err(DomainError::EmptyTranslationText);
    }
    // No need to count a whole book.
    if text.chars().nth(MAX_TRANSLATION_CHARS).is_some() {
        return Err(DomainError::TranslationTextTooLong);
    }
    Ok(text)
}

/// The tag of a language, such as `en` or `pt-BR`. It goes to online services: nothing
/// but letters, digits and hyphens gets there.
pub fn check_language_tag(tag: &str) -> Result<&str, DomainError> {
    let mut parts = tag.split('-');
    let language = parts.next().unwrap_or_default();
    let valid = tag.len() <= MAX_LANGUAGE_TAG
        && matches!(language.len(), 2..=3)
        && language.bytes().all(|byte| byte.is_ascii_alphabetic())
        && parts.all(|part| {
            matches!(part.len(), 1..=8) && part.bytes().all(|byte| byte.is_ascii_alphanumeric())
        });
    valid.then_some(tag).ok_or(DomainError::InvalidLanguageTag)
}

/// The language a book is written in, as the user corrects it: `en`, `ja`.
pub fn check_book_language(tag: &str) -> Result<&str, DomainError> {
    let primary = matches!(tag.len(), 2..=3) && tag.bytes().all(|byte| byte.is_ascii_lowercase());
    primary
        .then_some(tag)
        .ok_or(DomainError::InvalidLanguageTag)
}

#[cfg(test)]
mod tests {
    use super::TranslatorId::{self, Bing, Google, Offline};
    use super::{
        MAX_TRANSLATION_CHARS, TranslationSettings, check_book_language, check_language_tag,
        check_translation_text,
    };
    use crate::{AppState, DomainError, PreferencesSection};

    const fn chose(translator: TranslatorId, online_notice_seen: bool) -> TranslationSettings {
        TranslationSettings {
            translator,
            online_notice_seen,
            hover: true,
            target: None,
        }
    }

    #[test]
    fn an_online_translator_is_chosen_only_after_the_notice() {
        let mut state = AppState::default();
        assert_eq!(state.snapshot().translation, chose(Offline, false));
        for id in [Google, Bing] {
            let refused = state.choose_translator(id, false);
            assert_eq!(refused, Err(DomainError::OnlineNoticeNeeded));
        }
        assert_eq!(state.revision(), 0);
        assert_eq!(state.snapshot().translation, chose(Offline, false));

        state.choose_translator(Google, true).unwrap();
        assert_eq!(state.snapshot().translation, chose(Google, true));
        assert_eq!(state.revision(), 1);
    }

    #[test]
    fn the_notice_is_accepted_only_once() {
        let mut state = AppState::default();
        // The offline one has nothing to tell.
        state.choose_translator(Offline, true).unwrap();
        assert_eq!(state.snapshot().translation, chose(Offline, false));
        state.choose_translator(Google, true).unwrap();
        for id in [Offline, Bing, Bing, Google] {
            state.choose_translator(id, false).unwrap();
            assert_eq!(state.snapshot().translation, chose(id, true));
        }
        assert_eq!(state.revision(), 4, "only real changes count");
    }

    #[test]
    fn restoring_goes_back_to_offline_and_keeps_the_accepted_notice() {
        let mut state = AppState::default();
        state.choose_translator(Bing, true).unwrap();
        let section = PreferencesSection::from_tag("translation").unwrap();
        state.restore(section).unwrap();
        assert_eq!(state.snapshot().translation, chose(Offline, true));
        assert_eq!(state.revision(), 2);
        state.restore(section).unwrap();
        assert_eq!(state.revision(), 2, "already the default");
    }

    #[test]
    fn a_saved_online_choice_without_the_notice_goes_back_to_offline() {
        for (saved, kept) in [
            (chose(Google, false), chose(Offline, false)),
            (chose(Bing, false), chose(Offline, false)),
            (chose(Bing, true), chose(Bing, true)),
            (chose(Offline, true), chose(Offline, true)),
        ] {
            let state = AppState::default().with_translation(saved);
            assert_eq!(state.snapshot().translation, kept);
            assert_eq!(state.revision(), 0);
        }
    }

    #[test]
    fn the_text_is_trimmed_and_has_a_limit() {
        assert_eq!(check_translation_text("  Hi. \n"), Ok("Hi."));
        for blank in ["", " \n\t"] {
            let refused = check_translation_text(blank);
            assert_eq!(refused, Err(DomainError::EmptyTranslationText));
        }
        let longest = "ã".repeat(MAX_TRANSLATION_CHARS);
        assert_eq!(check_translation_text(&longest), Ok(longest.as_str()));
        let longer = format!("{longest}a");
        let refused = check_translation_text(&longer);
        assert_eq!(refused, Err(DomainError::TranslationTextTooLong));
    }

    #[test]
    fn only_the_tag_of_a_language_is_accepted() {
        for tag in ["en", "pt-BR", "zh-Hant-TW", "fil", "es-419"] {
            assert_eq!(check_language_tag(tag), Ok(tag));
        }
        for tag in [
            "",
            "e",
            "english",
            "en_US",
            "en-",
            "-en",
            "en US",
            "en&x",
            "pt-BR-",
            "12",
            "é",
            "en-abcdefghi",
            "en-a-b-c-d-e-f-g-h-i-j-k-l-m-n-o-p-q-r-s",
        ] {
            let refused = check_language_tag(tag);
            assert_eq!(refused, Err(DomainError::InvalidLanguageTag), "{tag:?}");
        }
    }

    #[test]
    fn a_new_installation_translates_offline() {
        assert_eq!(TranslatorId::default(), Offline);
    }

    #[test]
    fn the_saved_names_never_change() {
        for (id, name) in [
            (Offline, "\"offline\""),
            (Google, "\"google\""),
            (Bing, "\"bing\""),
        ] {
            assert_eq!(serde_json::to_string(&id).unwrap(), name);
            assert_eq!(serde_json::from_str::<TranslatorId>(name).unwrap(), id);
        }
        assert!(serde_json::from_str::<TranslatorId>("\"other\"").is_err());
    }

    #[test]
    fn the_language_to_translate_to_is_kept_until_the_restore() {
        let mut state = AppState::default();
        assert_eq!(state.snapshot().translation.target, None);
        state.set_translation_target(Some("es".into())).unwrap();
        state.set_translation_target(Some("es".into())).unwrap();
        assert_eq!(state.snapshot().translation.target.as_deref(), Some("es"));
        assert_eq!(state.revision(), 1, "only real changes count");

        let refused = state.set_translation_target(Some("not a tag".into()));
        assert_eq!(refused, Err(DomainError::InvalidLanguageTag));
        assert_eq!(state.snapshot().translation.target.as_deref(), Some("es"));

        state.restore(PreferencesSection::Translation).unwrap();
        assert_eq!(state.snapshot().translation.target, None);
    }

    #[test]
    fn a_target_written_by_hand_is_dropped_when_it_is_no_tag() {
        let written: TranslationSettings = serde_json::from_str(r#"{ "target": "a b" }"#).unwrap();
        let state = AppState::default().with_translation(written);
        assert_eq!(state.snapshot().translation.target, None);
    }

    #[test]
    fn the_language_of_a_book_is_a_primary_tag() {
        for tag in ["en", "ja", "fil"] {
            assert_eq!(check_book_language(tag), Ok(tag));
        }
        for tag in ["", "e", "EN", "en-US", "english", "e1", "../a"] {
            let refused = check_book_language(tag);
            assert_eq!(refused, Err(DomainError::InvalidLanguageTag), "{tag}");
        }
    }
}
