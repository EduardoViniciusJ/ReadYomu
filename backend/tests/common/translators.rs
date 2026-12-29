//! Translators whose answers the tests decide.

use std::{
    path::Path,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering::SeqCst},
        mpsc::{Receiver, Sender, channel},
    },
    thread::{self, ThreadId},
    time::Duration,
};

use super::TestApp;
use readyomu_domain::TranslatorId::{self, Bing, Google, Offline};
use readyomu_lib::{
    catalog::{Downloads, Package},
    engines::{OfflineSource, OfflineTranslator},
    net,
    translation::Translation as AppTranslation,
};
use readyomu_translation::{
    Request, Translation, TranslationError, Translator, TranslatorState, Translators,
};

/// A request on its way: says it began and waits to be let go.
type Gate = (Sender<()>, Receiver<()>);

#[derive(Default)]
struct Shared {
    calls: Mutex<Vec<(TranslatorId, ThreadId)>>,
    failures: Mutex<Vec<(TranslatorId, TranslationError)>>,
    gate: Mutex<Option<Gate>>,
    no_engine: AtomicBool,
}

/// The three translators of a test, seen from outside.
#[derive(Clone, Default)]
pub struct Fakes(Arc<Shared>);

struct Fake(TranslatorId, Fakes);

impl Translator for Fake {
    fn id(&self) -> TranslatorId {
        self.0
    }

    fn version(&self) -> &str {
        "1"
    }

    fn state(&self) -> TranslatorState {
        match self.0 {
            Bing => TranslatorState::Resting,
            Google | Offline => TranslatorState::Ready,
        }
    }

    fn supports(&self, from: Option<&str>, _: &str) -> bool {
        from.is_some() || self.0 != Offline
    }

    fn translate(&self, request: &Request) -> Result<Translation, TranslationError> {
        let shared = &self.1.0;
        let call = (self.0, thread::current().id());
        shared.calls.lock().unwrap().push(call);
        let gate = shared.gate.lock().unwrap().take();
        if let Some((began, go)) = gate {
            began.send(()).unwrap();
            go.recv_timeout(Duration::from_secs(20)).unwrap();
        }
        let failures = shared.failures.lock().unwrap();
        if let Some((_, error)) = failures.iter().find(|(id, _)| *id == self.0) {
            return Err(*error);
        }
        Ok(Translation {
            text: format!("<{}>", request.text),
            senses: None,
            pronunciation: None,
            detected: Some("en".to_owned()),
        })
    }
}

/// The offline engine of the downloaded package.
struct Source(Fakes, Arc<Downloads>, Package);

impl OfflineSource for Source {
    fn available(&self) -> bool {
        !self.0.0.no_engine.load(SeqCst)
    }

    fn installed(&self) -> bool {
        self.1.installed(&self.2.without_dictionary())
    }

    fn load(&self) -> Result<Arc<dyn Translator>, TranslationError> {
        Ok(Arc::new(Fake(Offline, self.0.clone())))
    }
}

impl Fakes {
    /// As in a system that has no offline engine.
    pub fn without_engine() -> Self {
        let fakes = Self::default();
        fakes.0.no_engine.store(true, SeqCst);
        fakes
    }

    pub fn fail(&self, id: TranslatorId, error: TranslationError) {
        self.0.failures.lock().unwrap().push((id, error));
    }

    /// The next request says it began in the first and waits for the second.
    pub fn hold(&self) -> (Receiver<()>, Sender<()>) {
        let (began, wait_began) = channel();
        let (go, wait_go) = channel();
        *self.0.gate.lock().unwrap() = Some((began, wait_go));
        (wait_began, go)
    }

    /// Who was called, in order.
    pub fn calls(&self) -> Vec<TranslatorId> {
        let calls = self.0.calls.lock().unwrap();
        calls.iter().map(|(id, _)| *id).collect()
    }

    pub fn threads(&self) -> Vec<ThreadId> {
        let calls = self.0.calls.lock().unwrap();
        calls.iter().map(|(_, thread)| *thread).collect()
    }

    /// An app that translates with the three fakes, all of them ready.
    pub fn app(&self, data_dir: &Path) -> TestApp {
        let fake = |id| -> Box<dyn Translator> { Box::new(Fake(id, self.clone())) };
        let translators = Translators::new(vec![fake(Offline), fake(Google), fake(Bing)]);
        let package = Package {
            id: "en-pt",
            files: Vec::new(),
        };
        self.app_with(data_dir, translators, package)
    }

    /// An app whose offline translator needs `package`.
    pub fn app_with_package(&self, data_dir: &Path, package: Package) -> TestApp {
        self.app_with(data_dir, Translators::new(Vec::new()), package)
    }

    /// Without translators, the list has the offline one of the package.
    fn app_with(&self, data_dir: &Path, mut list: Translators, package: Package) -> TestApp {
        let client = net::builder().build().unwrap();
        let downloads = Arc::new(Downloads::new(client, &data_dir.join("offline")));
        let source = Source(self.clone(), downloads.clone(), package.clone());
        let offline = OfflineTranslator::new(source, Duration::from_secs(600));
        if list.iter().next().is_none() {
            list = Translators::new(vec![Box::new(offline.clone())]);
        }
        super::app_with(
            data_dir,
            AppTranslation::new(list, offline, downloads, vec![package]),
        )
    }
}
