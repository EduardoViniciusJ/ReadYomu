//! Signed updates from GitHub Releases, through the official updater plugin.
//! Only this module talks to the plugin; the window has no `updater:` permission.

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime, Url};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

use crate::book_link;
use crate::ipc::interface::DataDir;

/// What the window shows about a new version.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub notes: Option<String>,
}

impl From<&Update> for UpdateInfo {
    fn from(update: &Update) -> Self {
        Self {
            version: update.version.clone(),
            notes: update.body.clone(),
        }
    }
}

/// The stable code of an updater error. Never its text, which may hold paths.
pub fn code(error: &Error) -> &'static str {
    match error {
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::SignedVersionMismatch { .. }
        | Error::MissingSignedVersion => "update_signature_invalid",
        Error::InsecureTransportProtocol => "update_insecure",
        Error::Reqwest(_) | Error::Network(_) | Error::ReleaseNotFound => "update_unavailable",
        _ => "update_failed",
    }
}

/// Endpoints must use `https`, also in debug builds, where the plugin only warns.
pub fn require_https(endpoints: &[Url]) -> Result<(), &'static str> {
    if !endpoints.is_empty() && endpoints.iter().all(|url| url.scheme() == "https") {
        Ok(())
    } else {
        Err("update_insecure")
    }
}

/// A new version is only offered if its package comes over `https`.
pub fn accept(update: Option<Update>) -> Result<Option<Update>, &'static str> {
    match update {
        Some(update) if update.download_url.scheme() != "https" => Err("update_insecure"),
        update => Ok(update),
    }
}

/// Whole percent downloaded; `None` while the size is unknown.
pub fn percent(done: u64, total: Option<u64>) -> Option<u8> {
    let total = total.filter(|total| *total > 0)?;
    Some((done.min(total) * 100 / total) as u8)
}

/// The new version, if any. Without the author's public key, updates are off.
pub(crate) async fn check<R: Runtime>(app: &AppHandle<R>) -> Result<Option<Update>, &'static str> {
    let (pubkey, endpoints) = settings(app);
    if pubkey.is_empty() {
        return Ok(None);
    }
    require_https(&endpoints)?;
    let updater = app.updater().map_err(|error| code(&error))?;
    accept(updater.check().await.map_err(|error| code(&error))?)
}

/// Updates are on only with the author's public key.
pub fn is_on<R: Runtime>(app: &AppHandle<R>) -> bool {
    !settings(app).0.is_empty()
}

/// The public key and the endpoints of `tauri.conf.json`. An endpoint that is
/// not a valid address is dropped; with none left, `require_https` refuses.
fn settings<R: Runtime>(app: &AppHandle<R>) -> (String, Vec<Url>) {
    let Some(updater) = app.config().plugins.0.get("updater") else {
        return (String::new(), Vec::new());
    };
    let pubkey = updater["pubkey"].as_str().unwrap_or_default().to_owned();
    let endpoints = updater["endpoints"]
        .as_array()
        .map(|all| {
            all.iter()
                .filter_map(|url| url.as_str()?.parse().ok())
                .collect()
        })
        .unwrap_or_default();
    (pubkey, endpoints)
}

/// Downloads, checks the signature and installs. On Windows the installer
/// closes the app; elsewhere the app restarts itself.
pub(crate) async fn install<R: Runtime>(
    app: &AppHandle<R>,
    update: Update,
    mut on_percent: impl FnMut(Option<u8>),
) -> Result<(), &'static str> {
    let mut done = 0u64;
    let mut last = None;
    let bytes = update
        .download(
            |chunk, total| {
                done += chunk as u64;
                let now = percent(done, total);
                if now != last {
                    last = now;
                    on_percent(now);
                }
            },
            || {},
        )
        .await
        .map_err(|error| code(&error))?;
    // Both on Windows, where the installer reopens the app, and in the restart below.
    let data_dir = app.state::<DataDir>();
    let version = app.package_info().version.to_string();
    book_link::mark_during_update(&data_dir.0, &crate::arguments(), &version, || {
        update.install(bytes)
    })
    .map_err(|error| code(&error))?;
    app.restart()
}
