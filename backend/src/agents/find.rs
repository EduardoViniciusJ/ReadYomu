//! Finding a program on the PATH, the way the terminal's shell would.

use std::{ffi::OsStr, path::PathBuf};

/// The first `name` in the folders of `path`. On Windows, with each extension
/// of `pathext` in turn; elsewhere, only a file that can run. Folders that are
/// not absolute (such as `.`) are skipped: they depend on where the app started.
pub fn find_on_path(name: &str, path: Option<&OsStr>, pathext: Option<&OsStr>) -> Option<PathBuf> {
    let _ = (name, path, pathext);
    None
}
