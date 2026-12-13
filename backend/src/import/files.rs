//! The library folder: `library/<book-id>/original.<ext>` and `cover.<ext>`.
//! Files are written to `library/.import-<id>/` first and moved in at the end.

use std::{
    fs, io,
    path::{Path, PathBuf},
};

use readyomu_domain::Cover;

use crate::store::NewBook;

const STAGING_PREFIX: &str = ".import-";

pub fn library_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("library")
}

/// Removes what an import cut short (app closed in the middle) left behind.
pub fn clean_leftovers(library: &Path) {
    let Ok(entries) = fs::read_dir(library) else {
        return;
    };
    for entry in entries.flatten() {
        if entry
            .file_name()
            .to_string_lossy()
            .starts_with(STAGING_PREFIX)
        {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

pub fn has_original(library: &Path, id: &str) -> bool {
    let Ok(entries) = fs::read_dir(library.join(id)) else {
        return false;
    };
    entries
        .flatten()
        .any(|entry| entry.file_name().to_string_lossy().starts_with("original."))
}

pub fn remove_book_dir(library: &Path, id: &str) {
    let _ = fs::remove_dir_all(library.join(id));
}

/// The files of one import, not yet in the library.
pub struct Staged(PathBuf);

/// Writes the copy of the original and the cover to a staging folder.
pub fn stage(
    library: &Path,
    book: &NewBook,
    original: &[u8],
    cover: Option<&Cover>,
) -> io::Result<Staged> {
    let dir = library.join(format!("{STAGING_PREFIX}{}", book.id));
    fs::create_dir_all(&dir)?;
    let staged = Staged(dir);
    let written = write_files(&staged.0, book, original, cover);
    match written {
        Ok(()) => Ok(staged),
        Err(error) => {
            staged.discard();
            Err(error)
        }
    }
}

fn write_files(
    dir: &Path,
    book: &NewBook,
    original: &[u8],
    cover: Option<&Cover>,
) -> io::Result<()> {
    fs::write(
        dir.join(format!("original.{}", book.format.tag())),
        original,
    )?;
    if let Some(cover) = cover {
        fs::write(
            dir.join(format!("cover.{}", cover.kind.extension())),
            &cover.bytes,
        )?;
    }
    Ok(())
}

impl Staged {
    /// Becomes `library/<id>`, replacing what was there.
    pub fn install(self, library: &Path, id: &str) -> Result<(), super::ImportError> {
        let target = library.join(id);
        let moved = match fs::remove_dir_all(&target) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => fs::rename(&self.0, &target),
        };
        if moved.is_err() {
            self.discard();
        }
        Ok(moved?)
    }

    pub fn discard(self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
