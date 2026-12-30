//! After a refusal, an online translator is left alone for a while.

use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};

use readyomu_domain::TranslatorId::{self, Bing, Google};
use readyomu_lib::engines::{OnlineService, Refusal, Resting};
use readyomu_translation::{
    Request, Scope, TextKind, Translation, TranslationError, Translator, TranslatorState,
    Translators,
};

const MINUTE: Duration = Duration::from_secs(60);
const SECOND: Duration = Duration::from_secs(1);

const REQUEST: Request = Request {
    text: "Hi.",
    from: Some("en"),
    to: "pt",
    kind: TextKind::Sentence,
};

/// A service, how often it was asked and the clock, all moved from outside.
#[derive(Clone)]
struct Setup {
    refusal: Arc<Mutex<Option<Refusal>>>,
    asked: Arc<AtomicUsize>,
    now: Arc<Mutex<Instant>>,
}

struct FakeService(TranslatorId, Setup);

impl OnlineService for FakeService {
    fn id(&self) -> TranslatorId {
        self.0
    }

    fn version(&self) -> &str {
        "1"
    }

    fn supports(&self, _: Option<&str>, _: &str) -> bool {
        true
    }

    fn ask(&self, _: &Request) -> Result<Translation, Refusal> {
        self.1.asked.fetch_add(1, SeqCst);
        match *self.1.refusal.lock().unwrap() {
            Some(refusal) => Err(refusal),
            None => Ok(Translation {
                text: "Oi.".to_owned(),
                senses: None,
                detected: None,
                pronunciation: None,
            }),
        }
    }
}

impl Setup {
    fn new(refusal: Option<Refusal>) -> Self {
        Self {
            refusal: Arc::new(Mutex::new(refusal)),
            asked: Arc::default(),
            now: Arc::new(Mutex::new(Instant::now())),
        }
    }

    fn translator(&self, id: TranslatorId) -> Resting<FakeService> {
        let now = self.now.clone();
        Resting::new(FakeService(id, self.clone()), move || *now.lock().unwrap())
    }

    fn wait(&self, time: Duration) {
        *self.now.lock().unwrap() += time;
    }

    fn recovers(&self) {
        *self.refusal.lock().unwrap() = None;
    }

    fn asked(&self) -> usize {
        self.asked.load(SeqCst)
    }
}

/// Refuses once with `refusal` and checks that the rest takes exactly `rest`.
fn assert_rests(refusal: Refusal, error: TranslationError, rest: Duration) {
    let setup = Setup::new(Some(refusal));
    let translator = setup.translator(Google);
    assert_eq!(translator.state(), TranslatorState::Ready);
    assert_eq!(translator.translate(&REQUEST), Err(error));
    setup.recovers();

    for wait in [Duration::ZERO, rest - SECOND] {
        setup.wait(wait);
        assert_eq!(translator.state(), TranslatorState::Resting, "{refusal:?}");
        assert_eq!(translator.translate(&REQUEST), Err(error), "{refusal:?}");
        assert_eq!(setup.asked(), 1, "{refusal:?}: asked while resting");
    }

    setup.wait(SECOND);
    assert_eq!(translator.state(), TranslatorState::Ready, "{refusal:?}");
    assert_eq!(translator.translate(&REQUEST).unwrap().text, "Oi.");
    assert_eq!(setup.asked(), 2);
}

#[test]
fn a_blocked_one_rests_ten_minutes() {
    let refusal = Refusal::Blocked { wait: None };
    assert_rests(refusal, TranslationError::Blocked, 10 * MINUTE);
}

#[test]
fn a_service_that_says_how_long_is_obeyed_up_to_an_hour() {
    for (asked, rest) in [
        (2 * MINUTE, 2 * MINUTE),
        (45 * MINUTE, 45 * MINUTE),
        (24 * 60 * MINUTE, 60 * MINUTE),
        (Duration::MAX, 60 * MINUTE),
        // Not a reason to insist right away.
        (Duration::ZERO, 30 * SECOND),
    ] {
        let refusal = Refusal::Blocked { wait: Some(asked) };
        assert_rests(refusal, TranslationError::Blocked, rest);
    }
}

#[test]
fn a_failure_rests_half_a_minute() {
    assert_rests(
        Refusal::Unavailable,
        TranslationError::Unavailable,
        30 * SECOND,
    );
}

/// `EngineFailed` is the translator on this computer, which has nothing to do with it.
#[test]
fn a_broken_answer_is_the_fault_of_the_online_service() {
    assert_rests(Refusal::Broken, TranslationError::BadAnswer, 30 * SECOND);
}

#[test]
fn a_text_that_is_too_long_is_not_a_reason_to_rest() {
    let setup = Setup::new(Some(Refusal::TooLong));
    let translator = setup.translator(Google);
    assert_eq!(
        translator.translate(&REQUEST),
        Err(TranslationError::TooLong)
    );
    assert_eq!(translator.state(), TranslatorState::Ready);
    setup.recovers();
    assert!(translator.translate(&REQUEST).is_ok());
}

#[test]
fn another_refusal_after_the_rest_starts_a_new_one() {
    let setup = Setup::new(Some(Refusal::Blocked { wait: None }));
    let translator = setup.translator(Bing);
    for asked in 1..=3 {
        assert_eq!(
            translator.translate(&REQUEST),
            Err(TranslationError::Blocked)
        );
        assert_eq!(
            translator.translate(&REQUEST),
            Err(TranslationError::Blocked)
        );
        assert_eq!(setup.asked(), asked);
        setup.wait(10 * MINUTE);
    }
}

#[test]
fn one_resting_leaves_the_other_working() {
    let blocked = Setup::new(Some(Refusal::Blocked { wait: None }));
    let working = Setup::new(None);
    let translators = Translators::new(vec![
        Box::new(blocked.translator(Google)),
        Box::new(working.translator(Bing)),
    ]);
    for _ in 0..3 {
        let answer = translators
            .translate(Google, Scope::Chosen, &REQUEST)
            .unwrap();
        assert_eq!(answer.translator, Bing);
        assert_eq!(answer.skipped[0].reason, TranslationError::Blocked);
    }
    assert_eq!((blocked.asked(), working.asked()), (1, 3));
}
