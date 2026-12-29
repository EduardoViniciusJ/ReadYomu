//! The dictionaries of the computer: ours, downloaded, and the ones the user imported.

mod file;
mod shelf_error;
mod stardict;

use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError, RwLock},
};

use readyomu_dictionary::WordSenses;

use crate::{catalog::DICTIONARY_FILE, store::new_id, translation::PACKAGES};

pub use file::{DictionaryError, DictionaryFile, Info};
pub use shelf_error::ShelfError;
use stardict::Source;

/// The tables of a dictionary, with nothing in them.
pub const SCHEMA: &str = include_str!("dictionary.sql");

/// Most dictionaries the user can import.
pub const MAX_IMPORTED: usize = 5;

/// The folder of the imported ones, in the data folder.
const FOLDER: &str = "dictionaries";

/// The id of ours, and of the package that brings it.
const OURS: &str = "en-pt";

/// The end of the name of an imported dictionary.
const EXTENSION: &str = "sqlite";

/// One dictionary file, and the name the app knows it by.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shelved {
    pub id: String,
    pub path: PathBuf,
}

/// A dictionary that is in the computer and can be read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Listed {
    pub id: String,
    pub info: Info,
    pub words: u32,
    pub ours: bool,
}

pub struct Dictionaries {
    imported: PathBuf,
    ours: Shelved,
    /// Held while the files are read: an open file cannot be deleted on Windows.
    reading: RwLock<()>,
    /// One import at a time, so the limits hold.
    importing: Mutex<()>,
}

impl Dictionaries {
    /// Ours comes with the package of the offline translator.
    pub(crate) fn of_app(data_dir: &Path) -> Self {
        let ours = Shelved {
            id: OURS.to_owned(),
            path: data_dir.join(PACKAGES).join(OURS).join(DICTIONARY_FILE),
        };
        Self::new(data_dir.join(FOLDER), ours)
    }

    /// `imported` is the folder of the imported ones. Neither needs to exist.
    /// Also deletes what an app closed halfway left behind.
    pub fn new(imported: PathBuf, ours: Shelved) -> Self {
        sweep(&imported);
        Self {
            imported,
            ours,
            reading: RwLock::default(),
            importing: Mutex::default(),
        }
    }

    /// What the dictionaries of these languages say, the imported ones first. One that
    /// cannot be read says nothing.
    pub fn look_up(
        &self,
        word: &str,
        from: &str,
        to: &str,
        enabled: impl Fn(&str) -> bool,
    ) -> Vec<WordSenses> {
        let _reading = self.reading.read().unwrap_or_else(PoisonError::into_inner);
        let mut found = Vec::new();
        for one in self.shelf().filter(|one| enabled(&one.id)) {
            found.extend(ask(&one.path, word, from, to).unwrap_or_default());
        }
        found
    }

    /// In the order they answer.
    pub fn list(&self) -> Vec<Listed> {
        let _reading = self.reading.read().unwrap_or_else(PoisonError::into_inner);
        let listed = self.shelf().filter_map(|one| {
            let file = DictionaryFile::open(&one.path).ok()?;
            Some(Listed {
                info: file.info().ok()?,
                words: file.words().ok()?,
                ours: one == self.ours,
                id: one.id,
            })
        });
        listed.collect()
    }

    /// Whether there is one with this id. Ours can be turned off before it is downloaded.
    pub fn has(&self, id: &str) -> bool {
        self.shelf().any(|one| one.id == id)
    }

    /// Makes a dictionary of the StarDict files next to `ifo`, which stay as they are.
    /// Gives its id.
    pub fn import(&self, ifo: &Path, from: &str, to: &str) -> Result<String, ShelfError> {
        let _importing = self
            .importing
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let source = Source::open(ifo)?;
        let mut known = self.list();
        known.retain(|one| !one.ours);
        let same =
            |info: &Info| info.name == source.header.name && info.from == from && info.to == to;
        if known.iter().any(|one| same(&one.info)) {
            return Err(ShelfError::AlreadyThere);
        }
        if known.len() >= MAX_IMPORTED {
            return Err(ShelfError::Full);
        }
        let id = new_id();
        source.write(from, to, &self.imported, &id)?;
        Ok(id)
    }

    /// Only an imported one.
    pub fn remove(&self, id: &str) -> Result<(), ShelfError> {
        self.while_closed(|| {
            // Found in the folder: what the window says never becomes a path.
            let found = imported_in(&self.imported)
                .into_iter()
                .find(|one| one.id == id);
            match fs::remove_file(found.ok_or(ShelfError::NotFound)?.path) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => Err(ShelfError::Disk),
                _ => Ok(()),
            }
        })
    }

    /// Runs `action` while no dictionary is open.
    pub fn while_closed<T>(&self, action: impl FnOnce() -> T) -> T {
        let _closed = self.reading.write().unwrap_or_else(PoisonError::into_inner);
        action()
    }

    /// The imported ones, in the order they came, and then ours.
    fn shelf(&self) -> impl Iterator<Item = Shelved> {
        let mut imported = imported_in(&self.imported);
        // The ids are made in the order of time.
        imported.sort_by(|one, other| one.id.cmp(&other.id));
        imported.into_iter().chain([self.ours.clone()])
    }
}

fn sweep(folder: &Path) {
    for file in fs::read_dir(folder).into_iter().flatten().flatten() {
        if file
            .path()
            .extension()
            .is_some_and(|end| end == stardict::PART)
        {
            let _ = fs::remove_file(file.path());
        }
    }
}

fn imported_in(folder: &Path) -> Vec<Shelved> {
    let files = fs::read_dir(folder).into_iter().flatten().flatten();
    let shelved = files.filter_map(|file| {
        let path = file.path();
        let id = path.file_stem()?.to_str()?.to_owned();
        (path.extension()? == EXTENSION).then_some(Shelved { id, path })
    });
    shelved.collect()
}

fn ask(path: &Path, word: &str, from: &str, to: &str) -> Result<Vec<WordSenses>, DictionaryError> {
    let file = DictionaryFile::open(path)?;
    let info = file.info()?;
    // One that explains words in their own language serves every reader.
    let explains = same_language(&info.to, to) || same_language(&info.from, &info.to);
    if same_language(&info.from, from) && explains {
        file.find(word, to)
    } else {
        Ok(Vec::new())
    }
}

/// Whatever the region: a book in `en-GB` uses a dictionary of `en`.
fn same_language(one: &str, other: &str) -> bool {
    let language = |tag: &str| {
        tag.split('-')
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase()
    };
    language(one) == language(other)
}
