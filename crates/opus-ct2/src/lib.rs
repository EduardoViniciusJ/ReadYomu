//! Offline English to Portuguese translation with OPUS-MT.

mod native;

use std::path::Path;

use readyomu_domain::TranslatorId;
use readyomu_translation::{Request, Translation, TranslationError, Translator, TranslatorState};

/// Longest accepted text, in bytes: far beyond any sentence.
const MAX_TEXT_LEN: usize = 4 * 1024;

/// The model and its conversion. Change it with the files, so saved translations expire.
pub const MODEL_VERSION: &str = "opus-mt-tc-big-en-pt-int8-1";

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
    fn id(&self) -> TranslatorId {
        TranslatorId::Offline
    }

    fn version(&self) -> &str {
        MODEL_VERSION
    }

    /// Once loaded, it is always ready.
    fn state(&self) -> TranslatorState {
        TranslatorState::Ready
    }

    fn supports(&self, from: Option<&str>, to: &str) -> bool {
        supports(from, to)
    }

    fn translate(&self, request: &Request) -> Result<Translation, TranslationError> {
        let token = request
            .from
            .and_then(|from| target_token(from, request.to))
            .ok_or(TranslationError::UnsupportedPair)?;
        let text = translate_one(request.text, |text| self.model.translate(text, token))?;
        Ok(Translation {
            text,
            senses: None,
            detected: None,
            pronunciation: None,
        })
    }
}

/// Whether the model translates this pair, which can be asked before loading it.
pub fn supports(from: Option<&str>, to: &str) -> bool {
    from.is_some_and(|from| target_token(from, to).is_some())
}

/// The name of the native library on this system, such as `libopus_ct2.so`.
pub fn library_file_name() -> String {
    use std::env::consts::{DLL_PREFIX, DLL_SUFFIX};
    format!("{DLL_PREFIX}opus_ct2{DLL_SUFFIX}")
}

/// The token that tells the model which Portuguese to write. English of any region
/// serves; the case of a tag means nothing.
fn target_token(from: &str, to: &str) -> Option<&'static str> {
    let language = from.split('-').next()?;
    if !language.eq_ignore_ascii_case("en") {
        return None;
    }
    match to.to_ascii_lowercase().as_str() {
        "pt" | "pt-br" => Some(">>pob<<"),
        "pt-pt" => Some(">>por<<"),
        _ => None,
    }
}

/// The model is trained on single sentences and drops some when given several at once:
/// who asks cuts the text.
fn translate_one(
    text: &str,
    translate: impl FnOnce(&str) -> Result<String, TranslationError>,
) -> Result<String, TranslationError> {
    match text.trim() {
        "" => Ok(String::new()),
        text if text.len() > MAX_TEXT_LEN => Err(TranslationError::TooLong),
        text => translate(text),
    }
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
    fn the_region_of_the_english_and_the_case_change_nothing() {
        for from in ["en", "en-US", "en-GB", "EN", "En-us", "en-Latn-US"] {
            for (to, token) in [
                ("pt", ">>pob<<"),
                ("PT", ">>pob<<"),
                ("pt-br", ">>pob<<"),
                ("PT-BR", ">>pob<<"),
                ("pt-pt", ">>por<<"),
                ("Pt-PT", ">>por<<"),
            ] {
                assert_eq!(target_token(from, to), Some(token), "{from} {to}");
                assert!(supports(Some(from), to), "{from} {to}");
            }
        }
        for other in ["", "-en", "eng", "enm-US", "fr-EN"] {
            assert_eq!(target_token(other, "pt"), None, "{other:?}");
        }
        assert!(!supports(None, "pt"));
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
    fn blank_text_translates_to_nothing() {
        let translated = translate_one("  ", |_| Ok("invented".to_owned()));
        assert_eq!(translated, Ok(String::new()));
    }

    #[test]
    fn text_that_is_too_long_never_reaches_the_engine() {
        let long = "a".repeat(MAX_TEXT_LEN + 1);
        let translated = translate_one(&long, |_| Ok(String::new()));
        assert_eq!(translated, Err(TranslationError::TooLong));
    }
}
