//! The library folder: `library/<book-id>/original.<ext>` and `cover.<ext>`.
//! Files are written to `library/.import-<id>/` first and moved in at the end.

use std::{
    fs, io,
    path::{Path, PathBuf},
};

use readyomu_domain::{BookFormat, Cover, ImageKind};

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

fn cover_name(kind: ImageKind) -> String {
    format!("cover.{}", kind.extension())
}

/// Where the cover of a book can be: only one of these exists.
pub fn cover_paths(library: &Path, id: &str) -> impl Iterator<Item = PathBuf> {
    let folder = library.join(id);
    let kinds = [
        ImageKind::Png,
        ImageKind::Jpeg,
        ImageKind::Webp,
        ImageKind::Gif,
    ];
    kinds
        .into_iter()
        .map(move |kind| folder.join(cover_name(kind)))
}

/// The copy of the book in the library.
pub fn original_path(library: &Path, id: &str, format: BookFormat) -> PathBuf {
    library.join(id).join(original_name(format))
}

fn original_name(format: BookFormat) -> String {
    format!("original.{}", format.tag())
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

/// Takes the folder of a book being removed out of its place, in one step. If the
/// app closes before it is deleted, `clean_leftovers` does it on the next start.
/// `None` if there is no folder.
pub fn set_aside(library: &Path, id: &str) -> io::Result<Option<Staged>> {
    let aside = library.join(format!("{STAGING_PREFIX}removed-{id}"));
    match fs::rename(library.join(id), &aside) {
        Ok(()) => Ok(Some(Staged(aside))),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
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
    fs::write(dir.join(original_name(book.format)), original)?;
    if let Some(cover) = cover {
        fs::write(dir.join(cover_name(cover.kind)), &cover.bytes)?;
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
