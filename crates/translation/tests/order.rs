//! Who translates, and who takes over when that one fails.

use std::sync::{Arc, Mutex};

use readyomu_domain::TranslatorId::{self, Bing, Google, Offline};
use readyomu_translation::{
    Answer, Request, Scope, Skipped, TextKind, Translation, TranslationError, Translator,
    TranslatorState, Translators,
};

type Calls = Arc<Mutex<Vec<TranslatorId>>>;

/// Translates to the languages in `targets`; the online ones also detect the source.
struct Fake {
    id: TranslatorId,
    targets: &'static [&'static str],
    failure: Option<TranslationError>,
    calls: Calls,
}

impl Translator for Fake {
    fn id(&self) -> TranslatorId {
        self.id
    }

    fn version(&self) -> &str {
        "1"
    }

    /// Never ready: a saved translation must be found even then.
    fn state(&self) -> TranslatorState {
        match self.id {
            Offline => TranslatorState::NeedsModel,
            Google | Bing => TranslatorState::Resting,
        }
    }

    fn supports(&self, from: Option<&str>, to: &str) -> bool {
        (from.is_some() || self.id != Offline) && self.targets.contains(&to)
    }

    fn translate(&self, _: &Request) -> Result<Translation, TranslationError> {
        self.calls.lock().unwrap().push(self.id);
        match self.failure {
            Some(error) => Err(error),
            None => Ok(Translation {
                text: format!("by {:?}", self.id),
                senses: None,
                detected: (self.id != Offline).then(|| "en".to_owned()),
                pronunciation: None,
            }),
        }
    }
}

/// The three translators, registered with the offline one first and the first
/// online one last, so the order of the list cannot pass for the right one.
struct Setup {
    offline: Option<TranslationError>,
    google: Option<TranslationError>,
    bing: Option<TranslationError>,
    offline_targets: &'static [&'static str],
    google_targets: &'static [&'static str],
}

const WORKING: Setup = Setup {
    offline: None,
    google: None,
    bing: None,
    offline_targets: &["pt"],
    google_targets: &["pt", "ja"],
};

impl Setup {
    /// The translators and the list of who was called.
    fn translators(self) -> (Translators, Calls) {
        let calls = Calls::default();
        let fake = |id, targets, failure| -> Box<dyn Translator> {
            let calls = calls.clone();
            Box::new(Fake {
                id,
                targets,
                failure,
                calls,
            })
        };
        let translators = Translators::new(vec![
            fake(Offline, self.offline_targets, self.offline),
            fake(Bing, &["pt", "ja"], self.bing),
            fake(Google, self.google_targets, self.google),
        ]);
        (translators, calls)
    }

    /// The answer and who was called, in order.
    fn ask(
        self,
        chosen: TranslatorId,
        scope: Scope,
        from: Option<&str>,
        to: &str,
    ) -> (Result<Answer, TranslationError>, Vec<TranslatorId>) {
        let (translators, calls) = self.translators();
        let answer = translators.translate(chosen, scope, &hi(from, to));
        let calls = calls.lock().unwrap().clone();
        (answer, calls)
    }
}

fn hi<'a>(from: Option<&'a str>, to: &'a str) -> Request<'a> {
    Request {
        text: "Hi.",
        from,
        to,
        kind: TextKind::Sentence,
    }
}

const BLOCKED: Option<TranslationError> = Some(TranslationError::Blocked);
const UNAVAILABLE: Option<TranslationError> = Some(TranslationError::Unavailable);
const NO_MODEL: Option<TranslationError> = Some(TranslationError::ModelMissing);

fn skipped(translator: TranslatorId, reason: TranslationError) -> Skipped {
    Skipped { translator, reason }
}

#[test]
fn the_chosen_translator_answers_alone() {
    for chosen in [Offline, Google, Bing] {
        let (answer, calls) = WORKING.ask(chosen, Scope::Chosen, Some("en"), "pt");
        let answer = answer.unwrap();
        assert_eq!(answer.translator, chosen);
        assert_eq!(answer.translation.text, format!("by {chosen:?}"));
        assert_eq!(answer.skipped, []);
        assert_eq!(calls, [chosen]);
    }
}

#[test]
fn when_google_fails_bing_takes_over() {
    let setup = Setup {
        google: BLOCKED,
        ..WORKING
    };
    let (answer, calls) = setup.ask(Google, Scope::Chosen, Some("en"), "pt");
    let answer = answer.unwrap();
    assert_eq!(answer.translator, Bing);
    assert_eq!(answer.skipped, [skipped(Google, TranslationError::Blocked)]);
    assert_eq!(calls, [Google, Bing]);
}

#[test]
fn when_bing_fails_google_takes_over() {
    let setup = Setup {
        bing: UNAVAILABLE,
        ..WORKING
    };
    let (answer, calls) = setup.ask(Bing, Scope::Chosen, Some("en"), "pt");
    let answer = answer.unwrap();
    assert_eq!(answer.translator, Google);
    assert_eq!(
        answer.skipped,
        [skipped(Bing, TranslationError::Unavailable)]
    );
    assert_eq!(calls, [Bing, Google]);
}

#[test]
fn when_both_online_fail_the_offline_takes_over() {
    let setup = Setup {
        google: BLOCKED,
        bing: UNAVAILABLE,
        ..WORKING
    };
    let (answer, calls) = setup.ask(Google, Scope::Chosen, Some("en"), "pt");
    let answer = answer.unwrap();
    assert_eq!(answer.translator, Offline);
    assert_eq!(
        answer.skipped,
        [
            skipped(Google, TranslationError::Blocked),
            skipped(Bing, TranslationError::Unavailable),
        ]
    );
    assert_eq!(calls, [Google, Bing, Offline]);
}

#[test]
fn when_all_fail_the_reason_is_the_one_of_the_chosen() {
    let setup = Setup {
        offline: NO_MODEL,
        google: UNAVAILABLE,
        bing: BLOCKED,
        ..WORKING
    };
    let (answer, calls) = setup.ask(Google, Scope::Chosen, Some("en"), "pt");
    assert_eq!(answer, Err(TranslationError::Unavailable));
    assert_eq!(calls, [Google, Bing, Offline]);
}

#[test]
fn a_failure_of_the_chosen_offline_never_reaches_the_network() {
    let setup = Setup {
        offline: NO_MODEL,
        ..WORKING
    };
    let (answer, calls) = setup.ask(Offline, Scope::Chosen, Some("en"), "pt");
    assert_eq!(answer, Err(TranslationError::ModelMissing));
    assert_eq!(calls, [Offline]);
}

#[test]
fn a_pair_the_chosen_offline_lacks_never_reaches_the_network() {
    let (answer, calls) = WORKING.ask(Offline, Scope::Chosen, Some("en"), "ja");
    assert_eq!(answer, Err(TranslationError::UnsupportedPair));
    assert_eq!(calls, []);
}

#[test]
fn an_unknown_source_never_takes_the_chosen_offline_to_the_network() {
    let (answer, calls) = WORKING.ask(Offline, Scope::Chosen, None, "pt");
    assert_eq!(answer, Err(TranslationError::UnsupportedPair));
    assert_eq!(calls, []);
}

#[test]
fn offline_only_ignores_an_online_choice() {
    for chosen in [Google, Bing] {
        let (answer, calls) = WORKING.ask(chosen, Scope::OfflineOnly, Some("en"), "pt");
        assert_eq!(answer.unwrap().translator, Offline);
        assert_eq!(calls, [Offline]);

        let setup = Setup {
            offline: NO_MODEL,
            ..WORKING
        };
        let (answer, calls) = setup.ask(chosen, Scope::OfflineOnly, Some("en"), "pt");
        assert_eq!(answer, Err(TranslationError::ModelMissing));
        assert_eq!(calls, [Offline]);

        let (answer, calls) = WORKING.ask(chosen, Scope::OfflineOnly, Some("en"), "ja");
        assert_eq!(answer, Err(TranslationError::UnsupportedPair));
        assert_eq!(calls, []);
    }
}

#[test]
fn who_lacks_the_pair_is_passed_over_without_counting_as_a_failure() {
    let setup = Setup {
        google_targets: &["pt"],
        ..WORKING
    };
    let (answer, calls) = setup.ask(Google, Scope::Chosen, Some("en"), "ja");
    let answer = answer.unwrap();
    assert_eq!(answer.translator, Bing);
    assert_eq!(answer.skipped, []);
    assert_eq!(calls, [Bing]);
}

#[test]
fn a_pair_nobody_has_is_unsupported() {
    let (answer, calls) = WORKING.ask(Google, Scope::Chosen, Some("en"), "fr");
    assert_eq!(answer, Err(TranslationError::UnsupportedPair));
    assert_eq!(calls, []);
}

#[test]
fn the_answer_tells_the_languages() {
    let (answer, _) = WORKING.ask(Google, Scope::Chosen, None, "pt");
    let answer = answer.unwrap();
    assert_eq!(answer.from.as_deref(), Some("en"), "the detected one");
    assert_eq!(answer.to, "pt");

    let (answer, _) = WORKING.ask(Google, Scope::Chosen, Some("en-GB"), "pt");
    assert_eq!(
        answer.unwrap().from.as_deref(),
        Some("en-GB"),
        "the one asked for"
    );
}

#[test]
fn a_request_nobody_wants_any_more_goes_to_nobody_else() {
    let setup = Setup {
        google: BLOCKED,
        ..WORKING
    };
    let (translators, calls) = setup.translators();
    let wanted = || calls.lock().unwrap().is_empty();
    let answer = translators.translate_while(Google, Scope::Chosen, &hi(Some("en"), "pt"), wanted);
    assert_eq!(answer, Err(TranslationError::Outdated));
    assert_eq!(*calls.lock().unwrap(), [Google]);
}

#[test]
fn an_answer_that_came_too_late_is_dropped() {
    let (translators, calls) = WORKING.translators();
    let wanted = || calls.lock().unwrap().is_empty();
    let answer = translators.translate_while(Google, Scope::Chosen, &hi(Some("en"), "pt"), wanted);
    assert_eq!(answer, Err(TranslationError::Outdated));

    let (translators, calls) = WORKING.translators();
    let answer =
        translators.translate_while(Google, Scope::Chosen, &hi(Some("en"), "pt"), || false);
    assert_eq!(answer, Err(TranslationError::Outdated));
    assert_eq!(*calls.lock().unwrap(), []);
}
