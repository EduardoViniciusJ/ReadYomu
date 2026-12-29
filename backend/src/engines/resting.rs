use std::{
    sync::{Mutex, MutexGuard, PoisonError},
    time::{Duration, Instant},
};

use readyomu_domain::TranslatorId;
use readyomu_translation::{Request, Translation, TranslationError, Translator, TranslatorState};

use super::{OnlineService, Refusal};

const AFTER_BLOCK: Duration = Duration::from_secs(10 * 60);
const AFTER_FAILURE: Duration = Duration::from_secs(30);
/// The most a service can ask for.
const LONGEST: Duration = Duration::from_secs(60 * 60);

/// An online translator that is left alone for a while after it refuses.
pub struct Resting<S> {
    service: S,
    now: Box<dyn Fn() -> Instant + Send + Sync>,
    rest: Mutex<Option<Rest>>,
}

#[derive(Clone, Copy)]
struct Rest {
    until: Instant,
    /// Why, which is also what whoever asks meanwhile gets.
    reason: TranslationError,
}

impl<S: OnlineService> Resting<S> {
    /// `now` is the clock, which the tests move.
    pub fn new(service: S, now: impl Fn() -> Instant + Send + Sync + 'static) -> Self {
        Self {
            service,
            now: Box::new(now),
            rest: Mutex::new(None),
        }
    }

    /// The rest it is taking, if any.
    fn current(&self) -> Option<Rest> {
        self.rest().filter(|rest| (self.now)() < rest.until)
    }

    /// Requests may end together: the longest rest wins.
    fn begin(&self, time: Duration, reason: TranslationError) {
        let until = (self.now)() + time;
        let mut rest = self.rest();
        if rest.is_none_or(|rest| rest.until < until) {
            *rest = Some(Rest { until, reason });
        }
    }

    /// What is inside stays valid even if a thread panicked while holding it.
    fn rest(&self) -> MutexGuard<'_, Option<Rest>> {
        self.rest.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// How long to leave the service alone, and the reason to show.
fn consequence(refusal: Refusal) -> (Option<Duration>, TranslationError) {
    match refusal {
        Refusal::Blocked { wait } => {
            let time = wait.map_or(AFTER_BLOCK, |wait| wait.clamp(AFTER_FAILURE, LONGEST));
            (Some(time), TranslationError::Blocked)
        }
        Refusal::Unavailable => (Some(AFTER_FAILURE), TranslationError::Unavailable),
        Refusal::Broken => (Some(AFTER_FAILURE), TranslationError::BadAnswer),
        Refusal::TooLong => (None, TranslationError::TooLong),
    }
}

impl<S: OnlineService> Translator for Resting<S> {
    fn id(&self) -> TranslatorId {
        self.service.id()
    }

    fn version(&self) -> &str {
        self.service.version()
    }

    fn state(&self) -> TranslatorState {
        match self.current() {
            Some(_) => TranslatorState::Resting,
            None => TranslatorState::Ready,
        }
    }

    fn supports(&self, from: Option<&str>, to: &str) -> bool {
        self.service.supports(from, to)
    }

    fn translate(&self, request: &Request) -> Result<Translation, TranslationError> {
        if let Some(rest) = self.current() {
            return Err(rest.reason);
        }
        self.service.ask(request).map_err(|refusal| {
            let (time, reason) = consequence(refusal);
            if let Some(time) = time {
                self.begin(time, reason);
            }
            reason
        })
    }
}
