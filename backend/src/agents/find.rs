//! Finding a program on the PATH, the way the terminal's shell would.

use std::{
    ffi::OsStr,
    path::{Path, PathBuf},
};

/// What Windows tries when `PATHEXT` is not set.
#[cfg(windows)]
const DEFAULT_PATHEXT: &str = ".COM;.EXE;.BAT;.CMD";

/// The first `name` in the folders of `path`. On Windows, with each extension
/// of `pathext` in turn; elsewhere, only a file that can run. Folders that are
/// not absolute (such as `.`) are skipped: they depend on where the app started.
pub fn find_on_path(name: &str, path: Option<&OsStr>, pathext: Option<&OsStr>) -> Option<PathBuf> {
    let candidates = candidates(name, pathext);
    std::env::split_paths(path?)
        .filter_map(|dir| unquoted(&dir))
        .filter(|dir| dir.is_absolute())
        .flat_map(|dir| candidates.iter().map(move |file| dir.join(file)))
        .find(|file| runs(file))
}

/// A folder of the PATH may come between double quotes.
fn unquoted(dir: &Path) -> Option<PathBuf> {
    let text = dir.to_str()?.trim_matches('"');
    (!text.is_empty()).then(|| PathBuf::from(text))
}

#[cfg(windows)]
fn candidates(name: &str, pathext: Option<&OsStr>) -> Vec<String> {
    let pathext = pathext
        .and_then(OsStr::to_str)
        .filter(|text| !text.trim().is_empty())
        .unwrap_or(DEFAULT_PATHEXT);
    pathext
        .split(';')
        .map(str::trim)
        .filter(|extension| extension.starts_with('.') && extension.len() > 1)
        .map(|extension| format!("{name}{}", extension.to_ascii_lowercase()))
        .collect()
}

#[cfg(unix)]
fn candidates(name: &str, _pathext: Option<&OsStr>) -> Vec<String> {
    vec![name.to_owned()]
}

#[cfg(windows)]
fn runs(file: &Path) -> bool {
    file.is_file()
}

#[cfg(unix)]
fn runs(file: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(file)
        .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
}
