//! The queue of the books to read: one thread, one book at a time.

use std::{
    panic::{AssertUnwindSafe, catch_unwind},
    path::Path,
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
    thread,
};

use readyomu_domain::{
    OcrEngine, OcrError, OcrPage, Scans, check_language_tag, ocr_language, stand_in_language,
};
use readyomu_formats::PdfScans;
use readyomu_ocr::SystemOcr;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use super::{
    BookReader, Chosen, Ended, OcrState, OcrStatus,
    queue::{Current, Problem, Queue},
};
use crate::{
    import::library_dir,
    indexer::Indexer,
    library::find,
    store::{Database, OcrJob, Store, StoreError},
};

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// Event sent to the main window for each page read and each change of state.
pub const PROGRESS_EVENT: &str = "ocr-progress";
const MAIN_WINDOW: &str = "main";

/// The engine of the app and its queue.
#[derive(Clone)]
pub struct Ocr(Arc<Inner>);

struct Inner {
    engine: Arc<dyn OcrEngine>,
    scans: Arc<dyn Scans>,
    queue: Queue,
    /// Held while a state is asked for and sent, so that none arrives after a newer one.
    saying: Mutex<()>,
}

impl Ocr {
    pub fn new(engine: Arc<dyn OcrEngine>, scans: Arc<dyn Scans>) -> Self {
        let queue = Queue::default();
        Self(Arc::new(Inner {
            engine,
            scans,
            queue,
            saying: Mutex::default(),
        }))
    }

    /// The engine of the system and the PDFium of the app.
    pub fn of_app(pdfium_dir: &Path) -> Self {
        let scans = PdfScans::new(pdfium_dir.to_path_buf());
        Self::new(Arc::new(SystemOcr), Arc::new(scans))
    }

    /// Starts the thread, which goes on with what the last run left.
    pub(crate) fn start<R: Runtime>(&self, app: &AppHandle<R>) {
        let (ocr, app) = (self.clone(), app.clone());
        thread::spawn(move || {
            let database = app.state::<Database>();
            // Without the library there is nothing to read.
            let Ok(store) = database.store() else {
                return;
            };
            ocr.0.queue.load(store.ocr.waiting().unwrap_or_default());
            loop {
                let current = ocr.0.queue.next();
                let say = || ocr.say(&app, store, &current.book_id);
                let library = library_dir(database.dir());
                let read = || ocr.read(store, &library, &current, &say);
                // A page nobody checked may break the engine: without this thread, no other
                // book would be read and this one could not be removed.
                let ended = catch_unwind(AssertUnwindSafe(read)).unwrap_or_else(|_| {
                    // Of the pages read before it broke.
                    let _ = store.search.remove(&current.book_id);
                    Err(Problem::Failed(OcrError::Failed.code()))
                });
                ocr.0.queue.end(&current, ended.err());
                app.state::<Indexer>().wake();
                say();
            }
        });
    }

    /// Tells the window how the reading of a book is, if it has scanned pages.
    pub(crate) fn say<R: Runtime>(&self, app: &AppHandle<R>, store: &Store, book_id: &str) {
        let _saying = self.0.saying.lock().unwrap_or_else(PoisonError::into_inner);
        // A lost event is not an error: the state can always be asked for.
        if let Ok(status) = self.status(store, book_id)
            && status.state != OcrState::None
        {
            let _ = app.emit_to(MAIN_WINDOW, PROGRESS_EVENT, status);
        }
    }

    /// Queues a book. `language` is the one to read it in; without it, the app finds out. A
    /// book without scanned pages changes nothing.
    pub(crate) fn enqueue(
        &self,
        store: &Store,
        book_id: &str,
        language: Option<&str>,
    ) -> Result<()> {
        find(store, book_id)?;
        if let Some(language) = language {
            check_language_tag(language).map_err(|error| error.code())?;
        }
        if store.content.scanned(book_id).map_err(code)?.is_empty() {
            return Ok(());
        }
        let choice = store.library.book_language_choice(book_id).map_err(code)?;
        let language = match language {
            Some(language) => {
                let found = ocr_language(language, &self.0.engine.languages());
                found.ok_or(OcrError::LanguageMissing.code())?
            }
            None => language_to_go_on(store, book_id, choice.as_deref())?,
        };
        let job = OcrJob {
            language,
            stopped: false,
            choice,
        };
        let saved = self
            .0
            .queue
            .push(book_id, || store.ocr.set_job(book_id, &job));
        saved.map_err(code)
    }

    /// The pages already read stay.
    pub(crate) fn cancel(&self, store: &Store, book_id: &str) -> Result<()> {
        find(store, book_id)?;
        let stopped = self.0.queue.cancel(book_id, || {
            let Some(job) = store.ocr.job(book_id)? else {
                return Ok(());
            };
            let job = OcrJob {
                stopped: true,
                ..job
            };
            store.ocr.set_job(book_id, &job)
        });
        stopped.map_err(code)
    }

    /// Ends the reading of a book and waits until its file is closed, to remove it. Whether
    /// there was one: if the book stays, it has to be queued again.
    pub(crate) fn let_go(&self, book_id: &str) -> bool {
        self.0.queue.let_go(book_id)
    }

    /// A book already here was imported again. If its text was lost and made again from the
    /// file, its pages get back what was read, and a reading left in the middle goes on.
    pub(crate) fn bring_back(&self, store: &Store, book_id: &str) -> Result<()> {
        let reader = self.reader(store, Path::new(""));
        if reader.give_back_texts(book_id)? {
            store.search.remove(book_id).map_err(code)?;
        }
        let job = store.ocr.job(book_id).map_err(code)?;
        let Some(job) = job.filter(|job| !job.stopped) else {
            return Ok(());
        };
        let is_idle = self.0.queue.doing(book_id).is_none();
        if is_idle && !reader.pending(book_id, &job.language)?.is_empty() {
            self.enqueue(store, book_id, None)?;
        }
        Ok(())
    }

    pub(crate) fn status(&self, store: &Store, book_id: &str) -> Result<OcrStatus> {
        find(store, book_id)?;
        let total = store.content.scanned(book_id).map_err(code)?.len() as u32;
        let mut status = OcrStatus::new(book_id, total);
        if total == 0 {
            return Ok(status);
        }
        // Before the job: what ends in between is then already saved.
        let doing = self.0.queue.doing(book_id);
        let job = store.ocr.job(book_id).map_err(code)?;
        if let Some(job) = job.as_ref().filter(|job| !job.language.is_empty()) {
            let reader = self.reader(store, Path::new(""));
            let left = reader.pending(book_id, &job.language)?.len() as u32;
            status.count.done = total.saturating_sub(left);
            status.language = Some(job.language.clone());
        }
        let is_whole = status.count.done == total;
        status.state = match (doing, job) {
            (Some(state), _) => state,
            (None, None) => OcrState::Unread,
            (None, Some(_)) if is_whole => OcrState::Finished,
            (None, Some(job)) if job.stopped => OcrState::Stopped,
            (None, Some(_)) => self.ended_early(&mut status, book_id),
        };
        Ok(status)
    }

    /// The books being read, the ones that wait and the ones that could not be read.
    pub(crate) fn list(&self, store: &Store) -> Vec<OcrStatus> {
        let ids = self.0.queue.ids().into_iter();
        // One may be removed meanwhile.
        let statuses = ids.filter_map(|id| self.status(store, &id).ok());
        // When the app opens, the books already read go through the queue too.
        statuses
            .filter(|status| status.count.done < status.count.total)
            .collect()
    }

    /// Why a book that nobody cancelled still has pages to read.
    fn ended_early(&self, status: &mut OcrStatus, book_id: &str) -> OcrState {
        match self.0.queue.problem(book_id) {
            Some(Problem::Language(wanted)) => {
                let installed = self.0.engine.languages();
                let stand_in = |wanted: &String| stand_in_language(wanted, &installed);
                status.stand_in = wanted.as_ref().and_then(stand_in);
                status.language = wanted;
                OcrState::LanguageMissing
            }
            Some(Problem::Failed(code)) => {
                status.code = Some(code);
                OcrState::Failed
            }
            None if !self.0.queue.is_loaded() => OcrState::Queued,
            None => {
                status.count.failed = status.count.total - status.count.done;
                OcrState::Finished
            }
        }
    }

    /// `None` if the page has a text of its own or was not read.
    pub(crate) fn page(&self, store: &Store, book_id: &str, page: u32) -> Result<Option<OcrPage>> {
        find(store, book_id)?;
        store.ocr.page(book_id, page).map_err(code)
    }

    fn read(
        &self,
        store: &Store,
        library: &Path,
        current: &Current,
        say: &dyn Fn(),
    ) -> std::result::Result<Ended, Problem> {
        say();
        let reader = self.reader(store, library);
        let book_id = &current.book_id;
        let job = store.ocr.job(book_id).map_err(code)?;
        // Removed while it waited.
        let job = job.ok_or(StoreError::NotFound.code())?;
        let mut language = job.language;
        if language.is_empty() {
            language = match reader.language(book_id, &current.stop)? {
                Chosen::Ready(language) => language,
                Chosen::Missing(wanted) => return Err(Problem::Language(wanted)),
                Chosen::Stopped => return Ok(Ended::Stopped),
            };
            let stopped = current.stop.load(Ordering::SeqCst);
            let job = OcrJob {
                language: language.clone(),
                stopped,
                choice: job.choice,
            };
            let queue = &self.0.queue;
            // Cancelled or asked for in another language meanwhile: that one stays.
            let saved = queue.unless_stopped(current, || store.ocr.set_job(book_id, &job));
            if saved.map_err(code)?.is_none() {
                return Ok(Ended::Stopped);
            }
        }
        let stop: &AtomicBool = &current.stop;
        let ended = reader.read(book_id, &language, stop, &mut |_| say());
        ended.map_err(|error| {
            if error == OcrError::LanguageMissing.code() {
                return Problem::Language(Some(language));
            }
            Problem::Failed(error)
        })
    }

    fn reader<'a>(&'a self, store: &'a Store, library: &'a Path) -> BookReader<'a> {
        BookReader {
            store,
            library,
            engine: &*self.0.engine,
            scans: &*self.0.scans,
        }
    }
}

/// The one of the last reading, found or asked for, unless the user said another language of
/// the book since. Empty: it is still to be found.
fn language_to_go_on(store: &Store, book_id: &str, choice: Option<&str>) -> Result<String> {
    let job = store.ocr.job(book_id).map_err(code)?;
    let job = job.filter(|job| job.choice.as_deref() == choice);
    Ok(job.map(|job| job.language).unwrap_or_default())
}

fn code(error: StoreError) -> &'static str {
    error.code()
}
