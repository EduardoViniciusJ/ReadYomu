//! The offline engine is loaded only when needed and does not stay in memory.

use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst},
        mpsc::{Receiver, Sender, channel},
    },
    thread,
    time::{Duration, Instant},
};

use readyomu_domain::TranslatorId;
use readyomu_lib::engines::{OfflineSource, OfflineTranslator};
use readyomu_translation::{
    Request, TextKind, Translation, TranslationError, Translator, TranslatorState,
};

/// Longer than any test: the engine never leaves by itself.
const NEVER: Duration = Duration::from_secs(600);

/// What happened to the engines, seen from outside.
#[derive(Default)]
struct Watch {
    no_engine: AtomicBool,
    missing: AtomicBool,
    broken: AtomicBool,
    loads: AtomicUsize,
    in_memory: AtomicUsize,
    /// When there is one, a translation says it began and waits to be let go.
    gate: Mutex<Option<(Sender<()>, Receiver<()>)>>,
}

struct FakeEngine(Arc<Watch>);

impl Drop for FakeEngine {
    fn drop(&mut self) {
        self.0.in_memory.fetch_sub(1, SeqCst);
    }
}

impl Translator for FakeEngine {
    fn id(&self) -> TranslatorId {
        TranslatorId::Offline
    }

    fn version(&self) -> &str {
        "1"
    }

    fn state(&self) -> TranslatorState {
        TranslatorState::Ready
    }

    fn supports(&self, _: Option<&str>, _: &str) -> bool {
        true
    }

    fn translate(&self, request: &Request) -> Result<Translation, TranslationError> {
        let gate = self.0.gate.lock().unwrap().take();
        if let Some((began, go)) = gate {
            began.send(()).unwrap();
            go.recv_timeout(Duration::from_secs(20)).unwrap();
        }
        Ok(Translation {
            text: format!("<{}>", request.text),
            senses: None,
            detected: None,
            pronunciation: None,
        })
    }
}

struct FakeSource(Arc<Watch>);

impl OfflineSource for FakeSource {
    fn available(&self) -> bool {
        !self.0.no_engine.load(SeqCst)
    }

    fn installed(&self) -> bool {
        !self.0.missing.load(SeqCst)
    }

    fn load(&self) -> Result<Arc<dyn Translator>, TranslationError> {
        self.0.loads.fetch_add(1, SeqCst);
        // Long enough for two requests to meet here.
        thread::sleep(Duration::from_millis(50));
        if self.0.broken.load(SeqCst) {
            return Err(TranslationError::EngineFailed);
        }
        self.0.in_memory.fetch_add(1, SeqCst);
        Ok(Arc::new(FakeEngine(self.0.clone())))
    }
}

fn setup(idle: Duration) -> (OfflineTranslator, Arc<Watch>) {
    let watch = Arc::new(Watch::default());
    let translator = OfflineTranslator::new(FakeSource(watch.clone()), idle);
    (translator, watch)
}

fn translate(translator: &OfflineTranslator) -> Result<String, TranslationError> {
    let request = Request {
        text: "Hi.",
        from: Some("en"),
        to: "pt",
        kind: TextKind::Sentence,
    };
    translator
        .translate(&request)
        .map(|translation| translation.text)
}

fn wait_until_out_of_memory(watch: &Watch) {
    let start = Instant::now();
    while watch.in_memory.load(SeqCst) > 0 {
        assert!(
            start.elapsed() < Duration::from_secs(20),
            "it is still in memory"
        );
        thread::sleep(Duration::from_millis(5));
    }
}

/// With or without the package: downloading it would not help.
#[test]
fn without_the_engine_it_is_not_available() {
    for missing in [true, false] {
        let (translator, watch) = setup(NEVER);
        watch.no_engine.store(true, SeqCst);
        watch.missing.store(missing, SeqCst);
        assert_eq!(translator.state(), TranslatorState::Unavailable);
        assert_eq!(translate(&translator), Err(TranslationError::EngineMissing));
        assert_eq!(watch.loads.load(SeqCst), 0);
    }
}

#[test]
fn without_the_package_the_model_is_missing() {
    let (translator, watch) = setup(NEVER);
    watch.missing.store(true, SeqCst);
    assert_eq!(translator.state(), TranslatorState::NeedsModel);
    assert_eq!(translate(&translator), Err(TranslationError::ModelMissing));
    assert_eq!(watch.loads.load(SeqCst), 0);

    watch.missing.store(false, SeqCst);
    assert_eq!(translator.state(), TranslatorState::Ready);
    assert_eq!(translate(&translator).as_deref(), Ok("<Hi.>"));
}

#[test]
fn asking_about_it_does_not_load_it() {
    let (translator, watch) = setup(NEVER);
    assert!(translator.supports(Some("en"), "pt-BR"));
    assert!(!translator.supports(Some("pt"), "en"));
    assert!(!translator.supports(None, "pt"));
    assert_eq!(translator.id(), TranslatorId::Offline);
    assert!(!translator.version().is_empty());
    assert_eq!(translator.state(), TranslatorState::Ready);
    assert_eq!(watch.loads.load(SeqCst), 0);
}

#[test]
fn it_is_loaded_once_even_when_several_ask_at_the_same_time() {
    let (translator, watch) = setup(NEVER);
    thread::scope(|scope| {
        for _ in 0..4 {
            scope.spawn(|| assert_eq!(translate(&translator).as_deref(), Ok("<Hi.>")));
        }
    });
    assert_eq!(translate(&translator).as_deref(), Ok("<Hi.>"));
    assert_eq!(watch.loads.load(SeqCst), 1);
    assert_eq!(watch.in_memory.load(SeqCst), 1);
}

#[test]
fn it_leaves_the_memory_when_nobody_uses_it() {
    let (translator, watch) = setup(Duration::from_millis(100));
    for loads in 1..=2 {
        assert_eq!(translate(&translator).as_deref(), Ok("<Hi.>"));
        assert_eq!(watch.loads.load(SeqCst), loads);
        wait_until_out_of_memory(&watch);
    }
}

#[test]
fn each_use_makes_it_stay_longer() {
    let (translator, watch) = setup(Duration::from_secs(2));
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(4) {
        assert_eq!(translate(&translator).as_deref(), Ok("<Hi.>"));
        thread::sleep(Duration::from_millis(100));
    }
    assert_eq!(watch.loads.load(SeqCst), 1);
}

#[test]
fn unloading_frees_it_at_once_and_the_next_use_loads_it_again() {
    let (translator, watch) = setup(NEVER);
    translator.unload();
    assert_eq!(translate(&translator).as_deref(), Ok("<Hi.>"));
    assert_eq!(watch.in_memory.load(SeqCst), 1);
    // The app keeps one copy in the list and another to unload it.
    translator.clone().unload();
    assert_eq!(watch.in_memory.load(SeqCst), 0);
    assert_eq!(translate(&translator).as_deref(), Ok("<Hi.>"));
    assert_eq!(watch.loads.load(SeqCst), 2);
}

#[test]
fn unloading_lets_a_translation_finish() {
    let (translator, watch) = setup(NEVER);
    let (began, wait_begin) = channel();
    let (go, wait_go) = channel();
    *watch.gate.lock().unwrap() = Some((began, wait_go));
    let running = {
        let translator = translator.clone();
        thread::spawn(move || translate(&translator))
    };
    wait_begin.recv_timeout(Duration::from_secs(20)).unwrap();
    translator.unload();
    go.send(()).unwrap();
    assert_eq!(running.join().unwrap().as_deref(), Ok("<Hi.>"));
    assert_eq!(watch.in_memory.load(SeqCst), 0);
}

#[test]
fn a_package_deleted_by_hand_frees_the_engine() {
    let (translator, watch) = setup(NEVER);
    assert_eq!(translate(&translator).as_deref(), Ok("<Hi.>"));
    watch.missing.store(true, SeqCst);
    assert_eq!(translate(&translator), Err(TranslationError::ModelMissing));
    assert_eq!(watch.in_memory.load(SeqCst), 0);
}

#[test]
fn an_engine_that_does_not_load_is_tried_again_the_next_time() {
    let (translator, watch) = setup(NEVER);
    watch.broken.store(true, SeqCst);
    assert_eq!(translate(&translator), Err(TranslationError::EngineFailed));
    watch.broken.store(false, SeqCst);
    assert_eq!(translate(&translator).as_deref(), Ok("<Hi.>"));
    assert_eq!(watch.loads.load(SeqCst), 2);
}

#[test]
fn nothing_uses_or_loads_the_engine_while_its_files_are_touched() {
    let (translator, watch) = setup(NEVER);
    let (began, wait_begin) = channel();
    let (go, wait_go) = channel();
    *watch.gate.lock().unwrap() = Some((began, wait_go));
    let running = {
        let translator = translator.clone();
        thread::spawn(move || translate(&translator))
    };
    wait_begin.recv_timeout(Duration::from_secs(20)).unwrap();

    // A translation that does not end in time: the files are not touched.
    let patience = Duration::from_millis(50);
    assert_eq!(translator.while_unloaded(patience, || ()), None);

    let (waits, touched) = (translator.clone(), watch.clone());
    let touching = thread::spawn(move || {
        waits.while_unloaded(Duration::from_secs(20), || {
            assert_eq!(touched.in_memory.load(SeqCst), 0, "still in memory");
            // Long enough for the request below to arrive.
            thread::sleep(Duration::from_millis(300));
            touched.missing.store(true, SeqCst);
            touched.loads.load(SeqCst)
        })
    });
    thread::sleep(Duration::from_millis(100));
    go.send(()).unwrap();
    assert_eq!(running.join().unwrap().as_deref(), Ok("<Hi.>"));
    thread::sleep(Duration::from_millis(100));
    let meanwhile = translate(&translator);
    assert_eq!(touching.join().unwrap(), Some(1));
    assert_eq!(meanwhile, Err(TranslationError::ModelMissing));
    assert_eq!(watch.loads.load(SeqCst), 1);
}

#[test]
fn it_works_again_after_the_files_were_touched() {
    let (translator, watch) = setup(NEVER);
    for loads in 1..=2 {
        assert_eq!(translate(&translator).as_deref(), Ok("<Hi.>"));
        assert_eq!(watch.loads.load(SeqCst), loads);
        assert_eq!(translator.while_unloaded(NEVER, || 7), Some(7));
        assert_eq!(watch.in_memory.load(SeqCst), 0);
    }
}
