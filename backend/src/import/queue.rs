use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Runtime};

/// Event sent to the main window for each step of each file.
pub const PROGRESS_EVENT: &str = "import-progress";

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
    /// Files still waiting in the queue after this one.
    pub pending: usize,
}

/// The import queue. One worker thread imports the files in order.
pub struct Importer {}

impl Importer {
    pub fn start<R: Runtime>(app: &AppHandle<R>, data_dir: &Path) -> Self {
        let _ = (app, data_dir);
        Self {} // TDD: not implemented yet
    }

    /// Queues the files and returns one ticket per file, in the same order.
    pub fn enqueue(&self, paths: Vec<PathBuf>) -> Vec<u64> {
        let _ = paths;
        Vec::new() // TDD: not implemented yet
    }
}
