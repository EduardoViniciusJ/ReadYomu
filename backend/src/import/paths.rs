//! Paths sent by the interface. Checked before anything is queued.

use std::path::{Component, Path, PathBuf};

/// Most files one call may queue.
pub const MAX_FILES_PER_CALL: usize = 1_000;
/// Longer than any real path (Windows long paths go to 32 767 UTF-16 units).
const MAX_PATH_BYTES: usize = 4_096;
/// Extensions with a reader. PDF comes with T12.
const EXTENSIONS: [&str; 3] = ["epub", "pdf", "txt"];

/// Absolute paths of a known extension, without `..`. On Windows, only drive
/// paths: network (`\\server\share`) and device (`\\?\`, `\\.\`) paths are
/// refused, so a path can never make the app reach a remote machine.
pub fn validate_paths(paths: &[String]) -> Result<Vec<PathBuf>, &'static str> {
    if paths.len() > MAX_FILES_PER_CALL {
        return Err("too_many_files");
    }
    if paths.is_empty() {
        return Err("invalid_path");
    }
    paths.iter().map(|path| validate(path)).collect()
}

fn validate(text: &str) -> Result<PathBuf, &'static str> {
    if text.len() > MAX_PATH_BYTES || text.contains('\0') {
        return Err("invalid_path");
    }
    let path = Path::new(text);
    if !is_local_absolute(path) || path.components().any(|c| c == Component::ParentDir) {
        return Err("invalid_path");
    }
    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default();
    if !EXTENSIONS
        .iter()
        .any(|known| known.eq_ignore_ascii_case(extension))
    {
        return Err("unsupported_format");
    }
    Ok(path.to_owned())
}

#[cfg(windows)]
fn is_local_absolute(path: &Path) -> bool {
    use std::path::Prefix;
    let disk = matches!(
        path.components().next(),
        Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_))
    );
    disk && path.is_absolute()
}

#[cfg(not(windows))]
fn is_local_absolute(path: &Path) -> bool {
    path.is_absolute()
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn network_and_device_paths_are_refused() {
        for path in [
            r"\\server\share\book.epub",
            r"\\?\C:\book.epub",
            r"\\.\C:\book.epub",
            r"\\?\UNC\server\share\book.epub",
            r"C:book.epub",
            r"\book.epub",
        ] {
            assert_eq!(validate(path), Err("invalid_path"), "{path}");
        }
        assert!(validate(r"D:\Livros\a.epub").is_ok());
        assert!(validate(r"D:\Livros\a.PDF").is_ok());
    }
}
