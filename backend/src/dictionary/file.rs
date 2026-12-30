use std::path::Path;

use readyomu_dictionary::{Credit, Entry, Sense, WordSenses, word_key};
use rusqlite::{Connection, OpenFlags, OptionalExtension, Row, params};

/// Most entries and most base forms of one word. Real ones have far fewer.
const MOST: i64 = 20;

/// What the file says about itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Info {
    pub name: String,
    pub license: Option<String>,
    /// `{word}` is where the word goes.
    pub url: Option<String>,
    pub from: String,
    pub to: String,
}

/// The file is not a dictionary, or cannot be read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DictionaryError;

impl From<rusqlite::Error> for DictionaryError {
    fn from(_: rusqlite::Error) -> Self {
        Self
    }
}

/// A dictionary, open to be read only.
pub struct DictionaryFile(Connection);

/// A word that the one looked up is a form of.
struct Base {
    key: String,
    /// Empty for any.
    pos: String,
    rare: bool,
}

impl DictionaryFile {
    pub fn open(path: &Path) -> Result<Self, DictionaryError> {
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        Ok(Self(Connection::open_with_flags(path, flags)?))
    }

    pub fn info(&self) -> Result<Info, DictionaryError> {
        let needed = |name| self.info_value(name)?.ok_or(DictionaryError);
        Ok(Info {
            name: needed("name")?,
            license: self.info_value("license")?,
            url: self.info_value("url")?,
            from: needed("from")?,
            to: needed("to")?,
        })
    }

    /// How many words it explains.
    pub fn words(&self) -> Result<u32, DictionaryError> {
        let sql = "SELECT COUNT(*) FROM entries";
        Ok(self.0.query_row(sql, [], |row| row.get(0))?)
    }

    /// The word itself, then the words it is a form of: one item for each. In the
    /// language `to`, whose region goes first.
    pub fn find(&self, word: &str, to: &str) -> Result<Vec<WordSenses>, DictionaryError> {
        let Some(key) = word_key(word) else {
            return Ok(Vec::new());
        };
        let info = self.info()?;
        let mut found = Vec::new();
        let own = self.entries(&key, word, &[], to)?;
        if let Some((own_word, entries)) = own {
            found.push(senses(word, None, &own_word, entries, &info));
        }
        let mut bases = self.bases(&key)?;
        // A rare form is seldom what the page says: it counts when nothing else does.
        let common = !found.is_empty() || bases.iter().any(|base| !base.rare);
        bases.retain(|base| !(base.rare && common));
        for group in bases.chunk_by(|one, next| one.key == next.key) {
            if let Some((base, entries)) = self.entries(&group[0].key, word, group, to)? {
                found.push(senses(word, Some(base.clone()), &base, entries, &info));
            }
        }
        Ok(found)
    }

    fn info_value(&self, name: &str) -> Result<Option<String>, DictionaryError> {
        let sql = "SELECT value FROM info WHERE name = ?1";
        let value = self.0.query_row(sql, [name], |row| row.get(0));
        Ok(value.optional()?)
    }

    fn bases(&self, key: &str) -> Result<Vec<Base>, DictionaryError> {
        let sql = "SELECT base, pos, rare FROM forms WHERE key = ?1 AND base <> key
                   ORDER BY MIN(rare) OVER (PARTITION BY base), base, rare LIMIT ?2";
        let mut query = self.0.prepare(sql)?;
        let rows = query.query_map(params![key, MOST], |row| {
            Ok(Base {
                key: row.get(0)?,
                pos: row.get(1)?,
                rare: row.get(2)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// The entries of `key`, and the word as they write it. `forms` says in which parts
    /// of speech; none, in all.
    fn entries(
        &self,
        key: &str,
        asked: &str,
        forms: &[Base],
        to: &str,
    ) -> Result<Option<(String, Vec<Entry>)>, DictionaryError> {
        // `Polish` before `polish`, when that is what the page says.
        let sql = "SELECT id, word, pos, ipa, note FROM entries WHERE key = ?1
                   ORDER BY word <> ?2, id LIMIT ?3";
        let mut query = self.0.prepare(sql)?;
        let mut rows = query.query(params![key, asked.trim(), MOST])?;
        let mut word = None;
        let mut entries = Vec::new();
        while let Some(row) = rows.next()? {
            let mut entry = Entry {
                pos: row.get(2)?,
                ipa: row.get(3)?,
                senses: Vec::new(),
                note: row.get(4)?,
            };
            let pos = entry.pos.as_deref().unwrap_or_default();
            let any = forms.is_empty();
            if any
                || forms
                    .iter()
                    .any(|form| form.pos.is_empty() || form.pos == pos)
            {
                entry.senses = self.senses_of(row.get(0)?, to)?;
                word.get_or_insert(row.get(1)?);
                entries.push(entry);
            }
        }
        Ok(word.map(|word| (word, entries)))
    }

    fn senses_of(&self, entry: i64, to: &str) -> Result<Vec<Sense>, DictionaryError> {
        let sql = "SELECT text, hint, region FROM senses WHERE entry = ?1 ORDER BY position";
        let mut query = self.0.prepare(sql)?;
        let sense = |row: &Row| {
            Ok(Sense {
                text: row.get(0)?,
                hint: row.get(1)?,
                region: row.get(2)?,
            })
        };
        let rows = query.query_map([entry], sense)?;
        let mut senses: Vec<_> = rows.collect::<Result<_, _>>()?;
        let mine = region_of(to);
        for group in senses.chunk_by_mut(|one, next| one.hint == next.hint) {
            group.sort_by_key(|sense| sense.region.as_deref().is_some_and(|other| other != mine));
        }
        Ok(senses)
    }
}

fn senses(
    word: &str,
    base: Option<String>,
    entry: &str,
    entries: Vec<Entry>,
    info: &Info,
) -> WordSenses {
    let url = |url: &String| url.replace("{word}", &percent_encoded(entry));
    WordSenses {
        word: word.trim().to_owned(),
        base,
        credit: Credit {
            name: info.name.clone(),
            license: info.license.clone(),
            url: info.url.as_ref().map(url),
        },
        entries,
        chosen: None,
    }
}

/// `BR` when the language does not say.
fn region_of(tag: &str) -> &'static str {
    let mut parts = tag.split('-').skip(1);
    match parts.any(|part| part.eq_ignore_ascii_case("PT")) {
        true => "PT",
        false => "BR",
    }
}

/// For the path of an address.
fn percent_encoded(text: &str) -> String {
    let mut encoded = String::new();
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            encoded.push(char::from(byte));
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}
