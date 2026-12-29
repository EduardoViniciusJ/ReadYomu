//! Needs the native library and the model, so it runs only on demand:
//! `cargo test --release -p readyomu-opus-ct2 -- --ignored --nocapture`.

use std::{env, path::PathBuf, thread, time::Instant};

use readyomu_domain::TranslatorId;
use readyomu_opus_ct2::OpusTranslator;
use readyomu_translation::{Request, Scope, TextKind, TranslationError, Translator, Translators};

/// Both environment variables hold absolute paths.
fn path_from(variable: &str) -> PathBuf {
    env::var_os(variable).map_or_else(|| panic!("set {variable}"), PathBuf::from)
}

fn load() -> OpusTranslator {
    OpusTranslator::load(&path_from("OPUS_CT2_LIBRARY"), &path_from("OPUS_CT2_MODEL"))
        .expect("the library and the model load")
}

fn to_portuguese(text: &str) -> Request<'_> {
    Request {
        text,
        from: Some("en"),
        to: "pt-BR",
        kind: TextKind::Sentence,
    }
}

#[test]
#[ignore = "needs the native library and the model"]
fn translates_english_to_portuguese() {
    let start = Instant::now();
    let translators = Translators::new(vec![Box::new(load())]);
    println!("load: {} ms", start.elapsed().as_millis());

    let translate = |text: &str| {
        let start = Instant::now();
        let answer = translators
            .translate(TranslatorId::Offline, Scope::Chosen, &to_portuguese(text))
            .unwrap();
        let translated = answer.translation.text;
        println!("{} ms: {text} -> {translated}", start.elapsed().as_millis());
        translated
    };
    let hello = translate("Hello world").to_lowercase();
    assert!(hello.contains("olá") && hello.contains("mundo"), "{hello}");
    translate("Hello world");
    translate("book");
    translate("The old man sat by the window and watched the rain fall over the quiet village.");
    let question = translate("Do you think my microphone is broken?");
    assert!(
        question.contains('?') && question.contains("microfone"),
        "{question}"
    );
}

#[test]
#[ignore = "needs the native library and the model"]
fn several_threads_can_share_the_translator() {
    let translator = load();
    let expected = translator.translate(&to_portuguese("Good morning"));
    assert!(expected.is_ok());
    thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| {
                for _ in 0..5 {
                    let translated = translator.translate(&to_portuguese("Good morning"));
                    assert_eq!(translated, expected);
                }
            });
        }
    });
}

#[test]
#[ignore = "needs the native library and the model"]
fn a_missing_model_is_an_error() {
    let library = path_from("OPUS_CT2_LIBRARY");
    let missing = env::temp_dir().join("readyomu-no-such-model");
    assert_eq!(
        OpusTranslator::load(&library, &missing).err(),
        Some(TranslationError::EngineFailed)
    );
}
