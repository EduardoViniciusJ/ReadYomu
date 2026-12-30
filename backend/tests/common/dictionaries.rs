//! Dictionary files with a few words.

use std::{fs, path::Path};

use readyomu_lib::dictionary::SCHEMA;
use rusqlite::{Connection, params};

pub struct Maker(Connection);

/// A new dictionary from English to Portuguese, ready to be found.
pub fn dictionary(path: &Path, name: &str) -> Maker {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let file = Connection::open(path).unwrap();
    file.execute_batch(SCHEMA).unwrap();
    let maker = Maker(file);
    maker.info("name", name);
    maker.info("from", "en");
    maker.info("to", "pt")
}

impl Maker {
    pub fn info(&self, name: &str, value: &str) -> Self {
        let sql = "INSERT OR REPLACE INTO info VALUES (?1, ?2)";
        self.0.execute(sql, [name, value]).unwrap();
        // Another connection to the same file, so the calls can follow each other.
        Self(Connection::open(self.0.path().unwrap()).unwrap())
    }

    /// `senses`: text, hint and region, empty for none.
    pub fn entry(self, word: &str, pos: &str, senses: &[[&str; 3]]) -> Self {
        let sql = "INSERT INTO entries (key, word, pos, ipa) VALUES (?1, ?2, ?3, '/x/')";
        let key = word.to_lowercase();
        self.0.execute(sql, params![key, word, pos]).unwrap();
        let entry = self.0.last_insert_rowid();
        let some = |text: &str| (!text.is_empty()).then(|| text.to_owned());
        for (position, [text, hint, region]) in senses.iter().enumerate() {
            let sql = "INSERT INTO senses VALUES (?1, ?2, ?3, ?4, ?5)";
            let row = params![entry, position as i64, text, some(hint), some(region)];
            self.0.execute(sql, row).unwrap();
        }
        self
    }

    pub fn form(self, form: &str, base: &str, pos: &str, rare: bool) -> Self {
        let sql = "INSERT INTO forms VALUES (?1, ?2, ?3, ?4)";
        let row = params![form, base, pos, rare];
        self.0.execute(sql, row).unwrap();
        self
    }
}
