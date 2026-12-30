use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard, PoisonError},
};

use reqwest::Client;
use tauri::async_runtime;
use tokio::task::AbortHandle;

use super::{Package, PackageError, PackageFile, download};
use crate::update::percent;

/// How far the download of a package is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Progress {
    pub package: &'static str,
    /// In bytes, of all its files.
    pub done: u64,
    pub total: u64,
    pub stage: Stage,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stage {
    Downloading,
    Installed,
    Cancelled,
    Failed(PackageError),
}

/// Downloads packages into a folder, one at a time.
pub struct Downloads {
    client: Option<Client>,
    root: PathBuf,
    running: Arc<Mutex<Option<Running>>>,
}

struct Running {
    progress: Progress,
    task: AbortHandle,
}

impl Downloads {
    /// Also deletes what an app closed halfway left behind.
    /// Without a client, what is already there works and nothing else is downloaded.
    pub fn new(client: impl Into<Option<Client>>, root: &Path) -> Self {
        download::sweep(root);
        Self {
            client: client.into(),
            root: root.to_owned(),
            running: Arc::default(),
        }
    }

    /// Downloads what is missing, in the background. The last progress is the only one
    /// that is not `Downloading`.
    pub fn start(
        &self,
        package: Package,
        on_progress: impl Fn(Progress) + Send + 'static,
    ) -> Result<(), PackageError> {
        let client = self.client.clone().ok_or(PackageError::Network)?;
        // Held until the end: the task only reports once it is registered.
        let mut running = lock(&self.running);
        if running.is_some() {
            return Err(PackageError::Busy);
        }
        download::sweep(&self.root);
        let progress = Progress {
            package: package.id,
            done: 0,
            total: package.size(),
            stage: Stage::Downloading,
        };
        let on_progress = Arc::new(Mutex::new(on_progress));
        let report = Report {
            running: self.running.clone(),
            on_progress: on_progress.clone(),
            progress: progress.clone(),
        };
        let dir = self.dir(&package);
        let task = async_runtime::spawn(fetch_all(client, package, dir, report));
        let abort = task.inner().abort_handle();
        *running = Some(Running {
            progress,
            task: abort,
        });

        let running = self.running.clone();
        async_runtime::spawn(async move {
            let stage = match task.await {
                Ok(Ok(())) => Stage::Installed,
                Ok(Err(error)) => Stage::Failed(error),
                // Dropping the task already deleted the piece.
                Err(_) => Stage::Cancelled,
            };
            // Free for the next one before saying it ended.
            let last = lock(&running).take();
            if let Some(Running { progress, .. }) = last {
                lock(&on_progress)(Progress { stage, ..progress });
            }
        });
        Ok(())
    }

    /// Stops the running download, if any. Its last progress says when it stopped.
    pub fn cancel(&self) {
        if let Some(running) = &*lock(&self.running) {
            running.task.abort();
        }
    }

    /// The running download, if any.
    pub fn current(&self) -> Option<Progress> {
        let running = lock(&self.running);
        running.as_ref().map(|running| running.progress.clone())
    }

    /// Where the files of a package are.
    pub fn dir(&self, package: &Package) -> PathBuf {
        self.root.join(package.id)
    }

    /// Whether every file is there. The hashes were checked before each got its name.
    pub fn installed(&self, package: &Package) -> bool {
        let dir = self.dir(package);
        package
            .files
            .iter()
            .all(|file| download::has_size(file, &dir))
    }

    /// How many bytes of a package are not there.
    pub fn missing(&self, package: &Package) -> u64 {
        let dir = self.dir(package);
        let files = package.files.iter();
        let missing = files.filter(|file| !download::has_size(file, &dir));
        missing.map(|file| file.size).sum()
    }

    /// Deletes a package. Not while a download is running or a file of it is open: then
    /// the package stays whole.
    pub fn remove(&self, package: &Package) -> Result<(), PackageError> {
        // Held until the end, so no download starts in the middle.
        let running = lock(&self.running);
        if running.is_some() {
            return Err(PackageError::Busy);
        }
        // One step takes it away whole. Deleting may stop in the middle.
        let removed = self
            .root
            .join(format!("{}{}", package.id, download::REMOVED));
        let _ = fs::remove_dir_all(&removed);
        match fs::rename(self.dir(package), &removed) {
            Ok(()) => {
                // What stays is deleted when the app opens.
                let _ = fs::remove_dir_all(&removed);
                Ok(())
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            // What Windows says when a file is open.
            Err(error) if error.kind() == io::ErrorKind::PermissionDenied => {
                Err(PackageError::Busy)
            }
            Err(_) => Err(PackageError::Disk),
        }
    }
}

/// Tells how the download is going, at most once per percent.
struct Report<F> {
    running: Arc<Mutex<Option<Running>>>,
    on_progress: Arc<Mutex<F>>,
    progress: Progress,
}

impl<F: Fn(Progress)> Report<F> {
    fn add(&mut self, bytes: u64) {
        let before = percent(self.progress.done, Some(self.progress.total));
        self.progress.done += bytes;
        if percent(self.progress.done, Some(self.progress.total)) != before {
            self.send();
        }
    }

    fn send(&self) {
        if let Some(running) = &mut *lock(&self.running) {
            running.progress = self.progress.clone();
        }
        lock(&self.on_progress)(self.progress.clone());
    }
}

async fn fetch_all<F: Fn(Progress)>(
    client: Client,
    package: Package,
    dir: PathBuf,
    mut report: Report<F>,
) -> Result<(), PackageError> {
    report.send();
    fs::create_dir_all(&dir).map_err(|_| PackageError::Disk)?;
    for file in package.files {
        if already_there(file.clone(), dir.clone()).await {
            report.add(file.size);
        } else {
            download::fetch_file(&client, &file, &dir, |bytes| report.add(bytes)).await?;
        }
    }
    Ok(())
}

/// In a thread of its own: the model takes a while to read.
async fn already_there(file: PackageFile, dir: PathBuf) -> bool {
    async_runtime::spawn_blocking(move || download::is_there(&file, &dir))
        .await
        .unwrap_or(false)
}

/// What is inside stays valid even if a thread panicked while holding it.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
