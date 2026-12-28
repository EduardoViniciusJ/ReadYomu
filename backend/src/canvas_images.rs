//! The pictures of the canvas: `canvas-images/<book-id>/<image-id>.<ext>`. Not in the
//! folder of the book, which goes when the book is removed and its notes stay. The
//! window only names a book and a picture; the path is always built here.

use std::{
    collections::HashSet,
    ffi::OsString,
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
};

use readyomu_domain::{CanvasImage, DomainError, ImageKind, MAX_CANVAS_IMAGE_BYTES};
use serde::Serialize;

use crate::library::{check_id, find};
use crate::store::{Store, StoreError, new_id};
use crate::whole_file;

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// A picture that is now in the book.
#[derive(Debug, Serialize)]
pub struct AddedImage {
    id: String,
    width: u32,
    height: u32,
}

fn images_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("canvas-images")
}

fn file_name(id: &str, kind: ImageKind) -> String {
    format!("{id}.{}", kind.extension())
}

pub fn add(store: &Store, data_dir: &Path, book_id: &str, bytes: &[u8]) -> Result<AddedImage> {
    let book = find(store, book_id)?;
    let image = CanvasImage::read(bytes).map_err(DomainError::code)?;
    let id = new_id();
    let folder = images_dir(data_dir).join(&book.id);
    let file = folder.join(file_name(&id, image.kind));
    let written = fs::create_dir_all(&folder).and_then(|()| whole_file::write(&file, bytes));
    written.map_err(|error| StoreError::from(error).code())?;
    let library = &store.library;
    if let Err(error) = library.add_canvas_image(&book.id, &id, image, bytes.len()) {
        let _ = fs::remove_file(file);
        return Err(error.code());
    }
    Ok(AddedImage {
        id,
        width: image.width,
        height: image.height,
    })
}

/// A file the user chose. No more of it is read than a picture may have.
pub fn add_file(store: &Store, data_dir: &Path, book_id: &str, path: &Path) -> Result<AddedImage> {
    let mut bytes = Vec::new();
    let most = MAX_CANVAS_IMAGE_BYTES as u64 + 1;
    let read = File::open(path).and_then(|file| file.take(most).read_to_end(&mut bytes));
    read.map_err(|_| "file_unreadable")?;
    add(store, data_dir, book_id, &bytes)
}

pub fn read(store: &Store, data_dir: &Path, book_id: &str, image_id: &str) -> Result<Vec<u8>> {
    let book = find(store, book_id)?;
    check_id(image_id).map_err(|_| DomainError::InvalidValue.code())?;
    let image = store.library.canvas_image(&book.id, image_id);
    let image = image.map_err(|error| error.code())?;
    let folder = images_dir(data_dir).join(&book.id);
    // The id of the row, not the one that came.
    fs::read(folder.join(file_name(&image.id, image.kind))).map_err(|_| StoreError::NotFound.code())
}

/// The files of a book that was removed with its notes. What is left goes on the next start.
pub fn forget_book(data_dir: &Path, book_id: &str) {
    if check_id(book_id).is_ok() {
        let _ = fs::remove_dir_all(images_dir(data_dir).join(book_id));
    }
}

/// Deletes the pictures no card shows and the files of none. Only when the app starts:
/// until then, undoing brings a deleted card back.
pub fn clean(store: &Store, data_dir: &Path) {
    // Without the list, every file would look like one of none.
    let Ok(used) = store.library.used_canvas_images() else {
        return;
    };
    let books = used.iter().map(|image| image.book_id.clone().into());
    let files = used
        .iter()
        .map(|image| file_name(&image.id, image.kind).into());
    let dir = images_dir(data_dir);
    let _ = keep_only(&dir, &books.collect());
    let files = files.collect();
    for book in used
        .iter()
        .map(|image| &image.book_id)
        .collect::<HashSet<_>>()
    {
        let _ = keep_only(&dir.join(book), &files);
    }
}

fn keep_only(dir: &Path, names: &HashSet<OsString>) -> io::Result<()> {
    for entry in fs::read_dir(dir)?.flatten() {
        if names.contains(&entry.file_name()) {
            continue;
        }
        // A link is deleted, never what it leads to.
        let _ = match entry.file_type()?.is_dir() {
            true => fs::remove_dir_all(entry.path()),
            false => fs::remove_file(entry.path()),
        };
    }
    Ok(())
}
