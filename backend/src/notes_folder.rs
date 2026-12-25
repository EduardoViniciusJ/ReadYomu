//! The highlights and notes of many books, one Markdown file each, in a folder the user
//! chose. Only files at the top of the folder are touched, nothing is deleted, and a
//! file is only replaced when the app wrote it for the same book.

use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use readyomu_domain::UiLanguage;
use serde::Serialize;

use crate::library::find;
use crate::notes_document;
use crate::notes_export::{NotesExport, export};
use crate::store::{Store, new_id};

const NOT_SAVED: &str = "notes_not_saved";
/// Enough of a file to read its properties, even with many added by the user.
const HEAD_BYTES: u64 = 64 * 1024;

/// What happened to the chosen books. No path: only names of files and titles.
#[derive(Debug, Default, Serialize)]
pub struct FolderExport {
    /// Files that are now up to date.
    pub written: usize,
    /// Books without highlights or notes, so without a file.
    pub empty: usize,
    /// Files whose text the user changed: left as they were.
    pub edited: Vec<String>,
    /// Titles of the books whose file could not be written.
    pub failed: Vec<String>,
}

/// Refuses an id that is not of a book in the library.
pub fn check_books(store: &Store, book_ids: &[String]) -> Result<(), &'static str> {
    book_ids.iter().try_for_each(|id| find(store, id).map(drop))
}

pub fn export_folder(
    store: &Store,
    folder: &Path,
    book_ids: &[String],
    language: UiLanguage,
) -> Result<FolderExport, &'static str> {
    let mut folder = Folder::read(folder).map_err(|_| NOT_SAVED)?;
    let mut done = FolderExport::default();
    let mut seen = HashSet::new();
    for id in book_ids.iter().filter(|id| seen.insert(id.as_str())) {
        let notes = export(store, id, language)?;
        match folder.save(id, &notes) {
            Ok(Saved::Written) => done.written += 1,
            Ok(Saved::Empty) => done.empty += 1,
            Ok(Saved::Edited(name)) => done.edited.push(name),
            Err(_) => done.failed.push(find(store, id)?.title),
        }
    }
    if done.written == 0 && done.edited.is_empty() && !done.failed.is_empty() {
        return Err(NOT_SAVED);
    }
    Ok(done)
}

enum Saved {
    Written,
    Empty,
    Edited(String),
}

struct Folder {
    path: PathBuf,
    /// Every name in the folder, in lower case: some systems ignore the case.
    taken: HashSet<String>,
    /// The files the app wrote, by book.
    owned: HashMap<String, Vec<String>>,
}

impl Folder {
    fn read(path: &Path) -> io::Result<Self> {
        let mut folder = Self {
            path: path.to_owned(),
            taken: HashSet::new(),
            owned: HashMap::new(),
        };
        for entry in fs::read_dir(path)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            folder.taken.insert(name.to_lowercase());
            // A link is not a file here, so it is never followed nor replaced.
            let is_file = entry.file_type()?.is_file();
            if !is_file || !name.to_lowercase().ends_with(".md") {
                continue;
            }
            if let Some(book) = owner(&entry.path()) {
                folder.owned.entry(book).or_default().push(name);
            }
        }
        folder.owned.values_mut().for_each(|names| names.sort());
        Ok(folder)
    }

    fn save(&mut self, book_id: &str, notes: &NotesExport) -> io::Result<Saved> {
        match self.file_of(book_id, &notes.file_name) {
            Some(name) => self.update(name, book_id, &notes.markdown),
            None if notes.empty => Ok(Saved::Empty),
            None => {
                let name = self.free_name(&notes.file_name);
                self.write(&name, &notes_document::new(book_id, &notes.markdown))?;
                Ok(Saved::Written)
            }
        }
    }

    /// The file of the book, even if renamed. With copies of it, the one with the
    /// expected name.
    fn file_of(&self, book_id: &str, expected: &str) -> Option<String> {
        let names = self.owned.get(book_id)?;
        let expected = expected.to_lowercase();
        let same = names.iter().find(|name| name.to_lowercase() == expected);
        same.or(names.first()).cloned()
    }

    fn update(&self, name: String, book_id: &str, markdown: &str) -> io::Result<Saved> {
        let old = match fs::read_to_string(self.path.join(&name)) {
            Ok(old) => old,
            // Not text any more: someone else's content now.
            Err(error) if error.kind() == io::ErrorKind::InvalidData => {
                return Ok(Saved::Edited(name));
            }
            Err(error) => return Err(error),
        };
        match notes_document::update(&old, book_id, markdown) {
            Some(new) if new == old => Ok(Saved::Written),
            Some(new) => self.write(&name, &new).map(|()| Saved::Written),
            None => Ok(Saved::Edited(name)),
        }
    }

    /// `wanted`, or `wanted` with a number, whatever is not in the folder yet.
    fn free_name(&mut self, wanted: &str) -> String {
        let stem = wanted.strip_suffix(".md").unwrap_or(wanted);
        let mut name = wanted.to_owned();
        let mut number = 1;
        while !self.taken.insert(name.to_lowercase()) {
            number += 1;
            name = format!("{stem} ({number}).md");
        }
        name
    }

    /// The whole file or nothing: written aside, then put in place.
    fn write(&self, name: &str, text: &str) -> io::Result<()> {
        let part = self.path.join(format!(".readyomu-{}.tmp", new_id()));
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&part)?;
        let written = file
            .write_all(text.as_bytes())
            .and_then(|()| file.sync_all());
        drop(file);
        let placed = written.and_then(|()| fs::rename(&part, self.path.join(name)));
        if placed.is_err() {
            // Only the file made above.
            let _ = fs::remove_file(&part);
        }
        placed
    }
}

fn owner(path: &Path) -> Option<String> {
    let mut head = Vec::new();
    let file = fs::File::open(path).ok()?;
    file.take(HEAD_BYTES).read_to_end(&mut head).ok()?;
    notes_document::owner(&String::from_utf8_lossy(&head))
}
