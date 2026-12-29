//! What other parts of the app keep: saved translations and error codes.

use readyomu_dictionary::{Chosen, Credit, Entry, Sense, WordSenses};
use readyomu_translation::{Translation, TranslationError};

#[test]
fn a_translation_can_be_saved_and_read_back() {
    let sense = |text: &str, hint: Option<&str>| Sense {
        text: text.to_owned(),
        hint: hint.map(str::to_owned),
        region: None,
    };
    let translation = Translation {
        text: "foi".to_owned(),
        senses: Some(WordSenses {
            word: "went".to_owned(),
            base: Some("go".to_owned()),
            credit: Credit {
                name: "A dictionary".to_owned(),
                license: Some("CC BY-SA 4.0".to_owned()),
                url: None,
            },
            entries: vec![Entry {
                pos: Some("verb".to_owned()),
                ipa: None,
                senses: vec![sense("ir", Some("to move")), sense("partir", None)],
                note: None,
            }],
            chosen: Some(Chosen { entry: 0, sense: 1 }),
        }),
        detected: Some("en".to_owned()),
        pronunciation: Some("fu".to_owned()),
    };
    let saved = serde_json::to_string(&translation).unwrap();
    let read: Translation = serde_json::from_str(&saved).unwrap();
    assert_eq!(read, translation);
}

#[test]
fn the_error_codes_never_change() {
    for (error, code) in [
        (
            TranslationError::UnsupportedPair,
            "translation_unsupported_pair",
        ),
        (TranslationError::TooLong, "translation_too_long"),
        (TranslationError::ModelMissing, "translation_model_missing"),
        (TranslationError::EngineFailed, "translation_failed"),
        (
            TranslationError::EngineMissing,
            "translation_engine_missing",
        ),
        (TranslationError::BadAnswer, "translator_failed"),
        (TranslationError::Outdated, "translation_outdated"),
        (TranslationError::Blocked, "translator_blocked"),
        (TranslationError::Unavailable, "translator_unavailable"),
    ] {
        assert_eq!(error.code(), code);
    }
}
