//! The files of the offline translator: download, progress and removal.

use std::time::Duration;

use readyomu_translation::TranslationError;
use serde::Serialize;
use tauri::{Emitter, Manager, Runtime, State, WebviewWindow, async_runtime::spawn_blocking};

use super::{CommandError, MAIN_WINDOW, authorize};
use crate::{
    catalog::{Package, PackageError, Progress, Stage},
    dictionary::Dictionaries,
    translation::Translation,
};

const DOWNLOAD_EVENT: &str = "offline-download";

/// How long a removal waits for the translation that is running.
const REMOVAL_PATIENCE: Duration = Duration::from_secs(10);

#[derive(Debug, Serialize)]
pub struct PackageInfo {
    id: &'static str,
    /// In bytes.
    size: u64,
    /// Whether the app has the engine that uses it.
    available: bool,
    installed: bool,
    /// What is not in the computer yet, in bytes.
    missing: u64,
    /// Whether a dictionary comes with it.
    dictionary: bool,
    /// Only while it is being downloaded.
    progress: Option<Downloaded>,
}

/// In bytes.
#[derive(Debug, Serialize)]
struct Downloaded {
    done: u64,
    total: u64,
}

/// The last event of a download is the only one that is not `downloading`.
#[derive(Debug, Clone, Serialize)]
struct DownloadEvent {
    id: &'static str,
    done: u64,
    total: u64,
    stage: &'static str,
    /// Why it failed.
    code: Option<&'static str>,
}

impl From<Progress> for DownloadEvent {
    fn from(progress: Progress) -> Self {
        let (stage, code) = match progress.stage {
            Stage::Downloading => ("downloading", None),
            Stage::Installed => ("installed", None),
            Stage::Cancelled => ("cancelled", None),
            Stage::Failed(error) => ("failed", Some(error.code())),
        };
        Self {
            id: progress.package,
            done: progress.done,
            total: progress.total,
            stage,
            code,
        }
    }
}

/// Only what is in the catalog: the window never says a path or an address.
fn find(translation: &Translation, id: &str) -> Result<Package, CommandError> {
    let found = translation.packages.iter().find(|package| package.id == id);
    Ok(found.cloned().ok_or("package_not_found")?)
}

#[tauri::command(async)]
pub fn list_offline_packages<R: Runtime>(
    window: WebviewWindow<R>,
    translation: State<'_, Translation>,
) -> Result<Vec<PackageInfo>, CommandError> {
    authorize(window.label())?;
    let running = translation.downloads.current();
    let list = translation.packages.iter().map(|package| PackageInfo {
        id: package.id,
        size: package.size(),
        available: translation.offline.available(),
        installed: translation.downloads.installed(package),
        missing: translation.downloads.missing(package),
        dictionary: package.has_dictionary(),
        progress: running
            .as_ref()
            .filter(|running| running.package == package.id)
            .map(|running| Downloaded {
                done: running.done,
                total: running.total,
            }),
    });
    Ok(list.collect())
}

/// Starts the download. How it goes comes in the `offline-download` events.
#[tauri::command(async)]
pub fn download_offline_package<R: Runtime>(
    window: WebviewWindow<R>,
    translation: State<'_, Translation>,
    id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let package = find(&translation, &id)?;
    if !translation.offline.available() {
        return Err(TranslationError::EngineMissing.code().into());
    }
    let report = move |progress: Progress| {
        // Whoever missed it asks for the list again.
        let _ = window.emit_to(MAIN_WINDOW, DOWNLOAD_EVENT, DownloadEvent::from(progress));
    };
    let started = translation.downloads.start(package, report);
    Ok(started.map_err(PackageError::code)?)
}

#[tauri::command(async)]
pub fn cancel_offline_download<R: Runtime>(
    window: WebviewWindow<R>,
    translation: State<'_, Translation>,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    translation.downloads.cancel();
    Ok(())
}

/// Frees the engine, waits for the translation that is running and only then deletes the
/// files. If it takes too long, nothing is deleted.
#[tauri::command]
pub async fn remove_offline_package<R: Runtime>(
    window: WebviewWindow<R>,
    id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let app = window.app_handle().clone();
    let remove = move || {
        let translation = app.state::<Translation>();
        let package = find(&translation, &id)?;
        // The dictionary of the package may be open too.
        let dictionaries = app.state::<Dictionaries>();
        let remove = || dictionaries.while_closed(|| translation.downloads.remove(&package));
        let removed = translation.offline.while_unloaded(REMOVAL_PATIENCE, remove);
        let removed = removed.unwrap_or(Err(PackageError::Busy));
        Ok(removed.map_err(PackageError::code)?)
    };
    spawn_blocking(remove)
        .await
        .map_err(|_| PackageError::Disk.code())?
}
