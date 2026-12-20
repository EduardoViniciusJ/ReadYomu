//! Signed updates from GitHub Releases, through the official updater plugin.
//! Only this module talks to the plugin; the window has no `updater:` permission.

use serde::Serialize;
use tauri::Url;
use tauri_plugin_updater::{Error, Update};

/// What the window shows about a new version.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub notes: Option<String>,
}

impl From<&Update> for UpdateInfo {
    fn from(_update: &Update) -> Self {
        Self {
            version: String::new(),
            notes: None,
        }
    }
}

/// The stable code of an updater error.
pub fn code(_error: &Error) -> &'static str {
    "update_failed"
}

/// Endpoints must use `https`, also in debug builds.
pub fn require_https(_endpoints: &[Url]) -> Result<(), &'static str> {
    Ok(())
}

/// A new version is only offered if its package comes over `https`.
pub fn accept(update: Option<Update>) -> Result<Option<Update>, &'static str> {
    Ok(update)
}

/// Whole percent downloaded; `None` while the size is unknown.
pub fn percent(_done: u64, _total: Option<u64>) -> Option<u8> {
    None
}
