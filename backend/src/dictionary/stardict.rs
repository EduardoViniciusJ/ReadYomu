//! Turns the files of a StarDict dictionary into one of ours. They come from anywhere:
//! each is read up to a limit, and only then looked into.

use std::{
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
};

use flate2::read::MultiGzDecoder;
use readyomu_dictionary::{
    stardict::{
        Header, Item, MAX_ARTICLES, StarDictError, parse_index, parse_info, parse_synonyms,
        read_article, tidy,
    },
    word_key,
};
use rusqlite::{Connection, Transaction, params};

use super::{EXTENSION, SCHEMA, ShelfError};

/// In bytes, once unpacked.
const MAX_INFO: u64 = 64 * 1024;
const MAX_INDEX: u64 = 64 * 1024 * 1024;

/// Ends the name of a dictionary that is still being written.
pub const PART: &str = "part";

/// The files the user pointed at, with only the first one read.
pub struct Source {
    /// The path of all of them, without the ending.
    base: PathBuf,
    pub header: Header,
}

impl Source {
    pub fn open(ifo: &Path) -> Result<Self, ShelfError> {
        let ending = ifo.extension().unwrap_or_default();
        if !ending.eq_ignore_ascii_case("ifo") {
            return Err(StarDictError::NotStarDict.into());
        }
        let text = match read_limited(ifo, MAX_INFO) {
            Err(ShelfError::Refused(_)) => return Err(StarDictError::NotStarDict.into()),
            other => other?,
        };
        Ok(Self {
            base: ifo.with_extension(""),
            header: parse_info(&String::from_utf8_lossy(&text))?,
        })
    }

    /// Writes the dictionary into `folder`. Whole or not at all.
    pub fn write(&self, from: &str, to: &str, folder: &Path, id: &str) -> Result<(), ShelfError> {
        let articles = self.read(&["dict", "dict.dz"], MAX_ARTICLES as u64)?;
        let index = self.read(&["idx", "idx.gz"], MAX_INDEX)?;
        let items = parse_index(&index, &self.header, articles.len())?;
        // Some say they have other names and come without them: the words are all there.
        let synonyms = match self.read(&["syn", "syn.dz"], MAX_INDEX) {
            Err(ShelfError::Refused(StarDictError::Incomplete)) => Vec::new(),
            other => other?,
        };
        let synonyms = match synonyms.as_slice() {
            [] => Vec::new(),
            some => parse_synonyms(some, &self.header)?,
        };

        fs::create_dir_all(folder).map_err(|_| ShelfError::Disk)?;
        let place = folder.join(format!("{id}.{EXTENSION}"));
        let part = Part(place.with_added_extension(PART));
        let mut file = Connection::open(&part.0).map_err(disk)?;
        // Half a file is deleted, so nothing has to be undone in it.
        file.execute_batch("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;")
            .map_err(disk)?;
        let writing = file.transaction().map_err(disk)?;
        self.write_info(&writing, from, to).map_err(disk)?;
        let words = self
            .write_words(&writing, &items, &articles)
            .map_err(disk)?;
        if words == 0 {
            return Err(StarDictError::Corrupted.into());
        }
        write_synonyms(&writing, &synonyms, &items).map_err(disk)?;
        writing.commit().map_err(disk)?;
        file.close().map_err(|(_, error)| disk(error))?;
        part.place(&place).map_err(|_| ShelfError::Disk)
    }

    /// The first of these files that is there.
    fn read(&self, endings: &[&str], limit: u64) -> Result<Vec<u8>, ShelfError> {
        let paths = endings
            .iter()
            .map(|end| self.base.with_added_extension(end));
        let path = paths.into_iter().find(|path| path.exists());
        read_limited(&path.ok_or(StarDictError::Incomplete)?, limit)
    }

    fn write_info(&self, file: &Transaction, from: &str, to: &str) -> rusqlite::Result<()> {
        file.execute_batch(SCHEMA)?;
        let mut insert = file.prepare("INSERT INTO info VALUES (?1, ?2)")?;
        let url = self.header.website.as_deref().map(|url| ("url", url));
        let needed = [
            ("name", self.header.name.as_str()),
            ("from", from),
            ("to", to),
        ];
        for (name, value) in needed.into_iter().chain(url) {
            insert.execute([name, value])?;
        }
        Ok(())
    }

    /// Gives how many were written: a word nobody can look up stays out, as one with
    /// nothing to read.
    fn write_words(
        &self,
        file: &Transaction,
        items: &[Item],
        articles: &[u8],
    ) -> rusqlite::Result<usize> {
        let sql = "INSERT INTO entries (key, word, ipa, note) VALUES (?1, ?2, ?3, ?4)";
        let mut insert = file.prepare(sql)?;
        let mut written = 0;
        for item in items {
            let word = tidy(&String::from_utf8_lossy(item.word));
            let types = self.header.types.as_deref();
            let article = read_article(&articles[item.article.clone()], types);
            let note = (!article.text.is_empty()).then_some(article.text);
            if note.is_none() && article.ipa.is_none() {
                continue;
            }
            if let Some(key) = word_key(&word) {
                written += insert.execute(params![key, word, article.ipa, note])?;
            }
        }
        Ok(written)
    }
}

fn write_synonyms(
    file: &Transaction,
    synonyms: &[(&[u8], usize)],
    items: &[Item],
) -> rusqlite::Result<()> {
    let sql = "INSERT OR IGNORE INTO forms (key, base, pos, rare) VALUES (?1, ?2, '', 0)";
    let mut insert = file.prepare(sql)?;
    let key = |word| word_key(&tidy(&String::from_utf8_lossy(word)));
    for (name, of) in synonyms {
        if let (Some(name), Some(base)) = (key(name), key(items[*of].word))
            && name != base
        {
            insert.execute([name, base])?;
        }
    }
    Ok(())
}

/// A whole file, unpacked when it is packed. One larger than `limit` is refused before
/// the rest of it is read.
fn read_limited(path: &Path, limit: u64) -> Result<Vec<u8>, ShelfError> {
    let file = File::open(path).map_err(|_| ShelfError::Unreadable)?;
    let regular = file.metadata().is_ok_and(|about| about.is_file());
    if !regular {
        return Err(ShelfError::Unreadable);
    }
    let ending = path.extension().unwrap_or_default();
    let packed = ending == "gz" || ending == "dz";
    let mut bytes = Vec::new();
    let read = if packed {
        let mut unpacked = MultiGzDecoder::new(io::BufReader::new(file)).take(limit + 1);
        unpacked.read_to_end(&mut bytes)
    } else {
        file.take(limit + 1).read_to_end(&mut bytes)
    };
    match read {
        Ok(size) if size as u64 > limit => Err(StarDictError::TooLarge.into()),
        Ok(_) => Ok(bytes),
        Err(_) if packed => Err(StarDictError::Corrupted.into()),
        Err(_) => Err(ShelfError::Unreadable),
    }
}

fn disk(_: rusqlite::Error) -> ShelfError {
    ShelfError::Disk
}

/// A dictionary being written. It is deleted unless it gets to its place.
struct Part(PathBuf);

impl Part {
    fn place(self, place: &Path) -> io::Result<()> {
        File::options().write(true).open(&self.0)?.sync_all()?;
        fs::rename(&self.0, place)
    }
}

impl Drop for Part {
    fn drop(&mut self) {
        // Already gone when it got to its place.
        let _ = fs::remove_file(&self.0);
    }
}
