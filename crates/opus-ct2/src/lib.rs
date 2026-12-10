//! Offline English to Portuguese translation with OPUS-MT.

mod native;
mod sentences;

use std::path::Path;

use readyomu_translation::{TranslationError, Translator};

/// Longest accepted text, in bytes: far beyond any paragraph.
const MAX_TEXT_LEN: usize = 16 * 1024;

pub struct OpusTranslator {
    model: native::Model,
}

impl OpusTranslator {
    /// Loads the native library and the model folder. `library` must be an absolute path.
    pub fn load(library: &Path, model_dir: &Path) -> Result<Self, TranslationError> {
        let model = native::Model::load(library, model_dir)?;
        Ok(Self { model })
    }
}

impl Translator for OpusTranslator {
    fn supports(&self, from: &str, to: &str) -> bool {
        target_token(from, to).is_some()
    }

    fn translate(&self, text: &str, from: &str, to: &str) -> Result<String, TranslationError> {
        let token = target_token(from, to).ok_or(TranslationError::UnsupportedPair)?;
        translate_sentences(text, |sentence| self.model.translate(sentence, token))
    }
}

/// The name of the native library on this system, such as `libopus_ct2.so`.
pub fn library_file_name() -> String {
    use std::env::consts::{DLL_PREFIX, DLL_SUFFIX};
    format!("{DLL_PREFIX}opus_ct2{DLL_SUFFIX}")
}

/// The token that tells the model which Portuguese to write.
fn target_token(from: &str, to: &str) -> Option<&'static str> {
    match (from, to) {
        ("en", "pt" | "pt-BR") => Some(">>pob<<"),
        ("en", "pt-PT") => Some(">>por<<"),
        _ => None,
    }
}

/// The model is trained on single sentences and drops some when given several at once.
fn translate_sentences(
    text: &str,
    translate: impl Fn(&str) -> Result<String, TranslationError>,
) -> Result<String, TranslationError> {
    if text.len() > MAX_TEXT_LEN {
        return Err(TranslationError::EngineFailed);
    }
    let translated: Result<Vec<_>, _> = sentences::split(text).into_iter().map(translate).collect();
    Ok(translated?.join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_english_to_portuguese_is_supported() {
        assert_eq!(target_token("en", "pt-BR"), Some(">>pob<<"));
        assert_eq!(target_token("en", "pt"), Some(">>pob<<"));
        assert_eq!(target_token("en", "pt-PT"), Some(">>por<<"));
        assert_eq!(target_token("pt-BR", "en"), None);
        assert_eq!(target_token("en", "ja"), None);
    }

    #[test]
    fn the_library_name_follows_the_system() {
        let expected = if cfg!(windows) {
            "opus_ct2.dll"
        } else if cfg!(target_os = "macos") {
            "libopus_ct2.dylib"
        } else {
            "libopus_ct2.so"
        };
        assert_eq!(library_file_name(), expected);
    }

    #[test]
    fn sentences_are_translated_one_by_one() {
        let translated = translate_sentences("One. Two?", |text| Ok(format!("<{text}>")));
        assert_eq!(translated, Ok("<One.> <Two?>".to_owned()));
    }

    #[test]
    fn a_failed_sentence_fails_the_text() {
        let translated = translate_sentences("One. Two?", |text| match text {
            "Two?" => Err(TranslationError::EngineFailed),
            _ => Ok(String::new()),
        });
        assert_eq!(translated, Err(TranslationError::EngineFailed));
    }

    #[test]
    fn blank_text_translates_to_nothing() {
        let translated = translate_sentences("  ", |_| Ok("invented".to_owned()));
        assert_eq!(translated, Ok(String::new()));
    }

    #[test]
    fn text_that_is_too_long_never_reaches_the_engine() {
        let long = "a".repeat(MAX_TEXT_LEN + 1);
        let translated = translate_sentences(&long, |_| Ok(String::new()));
        assert_eq!(translated, Err(TranslationError::EngineFailed));
    }
}
