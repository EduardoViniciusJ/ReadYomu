use std::{
    sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError, Weak},
    thread,
    time::{Duration, Instant},
};

use readyomu_domain::TranslatorId;
use readyomu_translation::{Request, Translation, TranslationError, Translator, TranslatorState};

/// Where the engine comes from.
pub trait OfflineSource: Send + Sync {
    /// Whether the app came with the engine.
    fn available(&self) -> bool;
    /// Whether the package is in the computer.
    fn installed(&self) -> bool;
    /// Takes about a second and some hundreds of megabytes.
    fn load(&self) -> Result<Arc<dyn Translator>, TranslationError>;
}

/// The offline translator. The engine is only in memory while it is being used.
#[derive(Clone)]
pub struct OfflineTranslator {
    inner: Arc<Inner>,
}

struct Inner {
    source: Box<dyn OfflineSource>,
    idle: Duration,
    slot: Mutex<Slot>,
    /// A translation ended, or the files may be used again.
    changed: Condvar,
}

struct Slot {
    engine: Option<Arc<dyn Translator>>,
    last_use: Instant,
    /// Whether a thread is waiting to free the engine.
    watched: bool,
    /// Translations that did not end yet.
    running: usize,
    /// Who waits for them to end. New ones wait outside.
    closing: usize,
}

impl OfflineTranslator {
    /// The engine leaves the memory after `idle` without a request.
    pub fn new(source: impl OfflineSource + 'static, idle: Duration) -> Self {
        let slot = Slot {
            engine: None,
            last_use: Instant::now(),
            watched: false,
            running: 0,
            closing: 0,
        };
        let inner = Inner {
            source: Box::new(source),
            idle,
            slot: Mutex::new(slot),
            changed: Condvar::new(),
        };
        Self {
            inner: Arc::new(inner),
        }
    }

    /// Whether the app came with the engine. Without it, the package is of no use.
    pub fn available(&self) -> bool {
        self.inner.source.available()
    }

    /// Frees the engine now. A translation that already began finishes first.
    pub fn unload(&self) {
        self.inner.slot().engine = None;
    }

    /// Runs `action` with the engine out of the memory, such as to delete its files:
    /// no translation is running and none begins until it ends. `None`, without running
    /// it, if one is still running after `patience`.
    pub fn while_unloaded<T>(&self, patience: Duration, action: impl FnOnce() -> T) -> Option<T> {
        let inner = &self.inner;
        let mut slot = inner.slot();
        slot.closing += 1;
        let (mut slot, wait) = inner
            .changed
            .wait_timeout_while(slot, patience, |slot| slot.running > 0)
            .unwrap_or_else(PoisonError::into_inner);
        slot.closing -= 1;
        // Who waits outside only gets in when this lock is gone.
        inner.changed.notify_all();
        if wait.timed_out() {
            return None;
        }
        slot.engine = None;
        Some(action())
    }

    /// The engine, loaded if it is not. Who asks meanwhile waits for the same one.
    fn engine(&self) -> Result<InUse<'_>, TranslationError> {
        let inner = &*self.inner;
        if !inner.source.available() {
            return Err(TranslationError::EngineMissing);
        }
        let mut slot = inner
            .changed
            .wait_while(inner.slot(), |slot| slot.closing > 0)
            .unwrap_or_else(PoisonError::into_inner);
        // With the lock: the package may have just been removed.
        if !inner.source.installed() {
            slot.engine = None;
            return Err(TranslationError::ModelMissing);
        }
        let engine = match &slot.engine {
            Some(engine) => engine.clone(),
            None => slot.engine.insert(inner.source.load()?).clone(),
        };
        slot.last_use = Instant::now();
        slot.running += 1;
        if !slot.watched {
            let inner = Arc::downgrade(&self.inner);
            // Without the thread, the engine only stays longer in memory.
            slot.watched = thread::Builder::new()
                .name("offline-translator-idle".to_owned())
                .spawn(move || free_when_idle(&inner))
                .is_ok();
        }
        Ok(InUse {
            engine: Some(engine),
            inner,
        })
    }
}

/// The engine during one translation. Dropping it says that the translation ended,
/// even by a panic.
struct InUse<'a> {
    engine: Option<Arc<dyn Translator>>,
    inner: &'a Inner,
}

impl InUse<'_> {
    fn translate(&self, request: &Request) -> Result<Translation, TranslationError> {
        let engine = self.engine.as_ref();
        engine
            .ok_or(TranslationError::EngineFailed)?
            .translate(request)
    }
}

impl Drop for InUse<'_> {
    fn drop(&mut self) {
        // Before the count: who waits for it wants the engine out of the memory.
        self.engine = None;
        let mut slot = self.inner.slot();
        slot.running -= 1;
        slot.last_use = Instant::now();
        self.inner.changed.notify_all();
    }
}

impl Inner {
    /// What is inside stays valid even if a thread panicked while holding it.
    fn slot(&self) -> MutexGuard<'_, Slot> {
        self.slot.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Frees the engine if its time has come; if not, says how much is left.
    fn free_if_idle(&self) -> Option<Duration> {
        let mut slot = self.slot();
        let left = self.idle.saturating_sub(slot.last_use.elapsed());
        if !left.is_zero() {
            return Some(left);
        }
        slot.engine = None;
        slot.watched = false;
        None
    }
}

/// Does not keep the translator alive while it sleeps.
fn free_when_idle(inner: &Weak<Inner>) {
    while let Some(left) = inner.upgrade().and_then(|inner| inner.free_if_idle()) {
        thread::sleep(left);
    }
}

impl Translator for OfflineTranslator {
    fn id(&self) -> TranslatorId {
        TranslatorId::Offline
    }

    fn version(&self) -> &str {
        readyomu_opus_ct2::MODEL_VERSION
    }

    fn state(&self) -> TranslatorState {
        if !self.available() {
            TranslatorState::Unavailable
        } else if self.inner.source.installed() {
            TranslatorState::Ready
        } else {
            TranslatorState::NeedsModel
        }
    }

    fn supports(&self, from: Option<&str>, to: &str) -> bool {
        readyomu_opus_ct2::supports(from, to)
    }

    fn translate(&self, request: &Request) -> Result<Translation, TranslationError> {
        self.engine()?.translate(request)
    }
}
