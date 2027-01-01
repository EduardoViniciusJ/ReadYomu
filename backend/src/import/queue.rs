//! The import queue: one worker thread takes the files in order, so the window
//! never waits for the disk and two imports never race for the same book.

use std::{
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicU64, AtomicUsize, Ordering},
        mpsc::{self, Sender},
    },
    thread,
};

use readyomu_domain::FormatReader;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use super::{Imported, clean_leftovers, file_name, import_file, library_dir};
use crate::{indexer::Indexer, ocr::Ocr, store::Database};

/// Event sent to the main window for each step of each file.
pub const PROGRESS_EVENT: &str = "import-progress";
const MAIN_WINDOW: &str = "main";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Queued,
    Reading,
    Imported,
    AlreadyThere,
    Restored,
    Failed,
}

/// One step of one file. `ticket` is what `import_files` returned for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub ticket: u64,
    pub file_name: String,
    pub status: Status,
    pub book_id: Option<String>,
    pub code: Option<&'static str>,
    /// Files still waiting in the queue.
    pub pending: usize,
}

struct Job {
    ticket: u64,
    path: PathBuf,
}

type Notify = Arc<dyn Fn(Progress) + Send + Sync>;

/// The import queue. One worker thread imports the files in order.
pub struct Importer {
    jobs: Mutex<Sender<Job>>,
    next_ticket: AtomicU64,
    pending: Arc<AtomicUsize>,
    notify: Notify,
}

impl Importer {
    /// Starts the worker. It first removes what an interrupted import left.
    pub fn start<R: Runtime>(app: &AppHandle<R>, data_dir: &Path) -> Self {
        let emitter = app.clone();
        let notify: Notify = Arc::new(move |progress| {
            // A lost event is not an error: the library can always be read again.
            let _ = emitter.emit_to(MAIN_WINDOW, PROGRESS_EVENT, progress);
        });
        let (jobs, receiver) = mpsc::channel::<Job>();
        let pending = Arc::new(AtomicUsize::new(0));
        // Without a resource folder the path is relative, which the PDF reader refuses.
        let resources = app.path().resource_dir().unwrap_or_default();
        let worker = Worker {
            library: library_dir(data_dir),
            readers: readyomu_formats::readers(&pdfium_dir(&resources)),
            pending: pending.clone(),
            notify: notify.clone(),
        };
        let app = app.clone();
        thread::spawn(move || {
            clean_leftovers(&worker.library);
            for job in receiver {
                worker.run(&app, job);
            }
        });
        Self {
            jobs: Mutex::new(jobs),
            next_ticket: AtomicU64::new(1),
            pending,
            notify,
        }
    }

    /// Queues the files and returns one ticket per file, in the same order.
    pub fn enqueue(&self, paths: Vec<PathBuf>) -> Vec<u64> {
        let jobs = self.jobs.lock().unwrap_or_else(PoisonError::into_inner);
        paths
            .into_iter()
            .map(|path| {
                let ticket = self.next_ticket.fetch_add(1, Ordering::Relaxed);
                let pending = self.pending.fetch_add(1, Ordering::SeqCst) + 1;
                (self.notify)(progress(ticket, &path, Status::Queued, pending));
                // The worker lives as long as the app, so the send cannot fail.
                let _ = jobs.send(Job { ticket, path });
                ticket
            })
            .collect()
    }
}

struct Worker {
    library: PathBuf,
    readers: Vec<Box<dyn FormatReader>>,
    pending: Arc<AtomicUsize>,
    notify: Notify,
}

impl Worker {
    fn run<R: Runtime>(&self, app: &AppHandle<R>, job: Job) {
        let pending = self.pending.fetch_sub(1, Ordering::SeqCst) - 1;
        (self.notify)(progress(job.ticket, &job.path, Status::Reading, pending));
        let database = app.state::<Database>();
        let result = match database.store() {
            Ok(store) => import_file(store, &self.library, &self.readers, &job.path)
                .map_err(|error| error.code()),
            Err(error) => Err(error.code()),
        };
        let pending = self.pending.load(Ordering::SeqCst);
        let mut done = progress(job.ticket, &job.path, Status::Failed, pending);
        match result {
            Ok(imported) => {
                done.status = match &imported {
                    Imported::New(_) => Status::Imported,
                    Imported::AlreadyThere(_) => Status::AlreadyThere,
                    Imported::Restored(_) => Status::Restored,
                };
                done.book_id = Some(imported.book_id().to_owned());
                read_scanned_pages(app, &imported);
                app.state::<Indexer>().wake();
            }
            Err(code) => done.code = Some(code),
        }
        (self.notify)(done);
    }
}

/// Of a book that comes in now. The ones already there wait for the user, and only have
/// back what was read of them.
fn read_scanned_pages<R: Runtime>(app: &AppHandle<R>, imported: &Imported) {
    let database = app.state::<Database>();
    let Ok(store) = database.store() else {
        return;
    };
    let ocr = app.state::<Ocr>();
    // If it fails, the book is in the library anyway, with a button to try again.
    let _ = match imported {
        Imported::New(id) | Imported::Restored(id) => ocr.enqueue(store, id, None),
        Imported::AlreadyThere(id) => ocr.bring_back(store, id),
    };
    ocr.say(app, store, imported.book_id());
}

/// PDFium ships with the app as a Tauri resource (`bundle.resources`), filled by
/// backend/pdfium/fetch.sh. If it is not there, PDFs fail with
/// `pdf_engine_missing`.
pub fn pdfium_dir(resource_dir: &Path) -> PathBuf {
    resource_dir.join("pdfium")
}

fn progress(ticket: u64, path: &Path, status: Status, pending: usize) -> Progress {
    Progress {
        ticket,
        file_name: file_name(path),
        status,
        book_id: None,
        code: None,
        pending,
    }
}
