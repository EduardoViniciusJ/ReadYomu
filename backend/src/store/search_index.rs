use std::{
    collections::{BTreeMap, HashMap},
    ops::Range,
    path::Path,
    sync::Mutex,
};

use readyomu_domain::blocks;
use rusqlite::{Connection, Transaction, TransactionBehavior, params};

use super::{StoreError, Texts, content::open_rebuildable, lock};

const SCHEMA: &str = include_str!("search_index.sql");
/// A file of any other version is deleted and built again.
const VERSION: usize = 1;

/// `search.db`: in which blocks of the books each group of three letters is. It can
/// always be built again, and the search works without it.
#[derive(Debug)]
pub struct SearchIndex(Option<Connections>);

/// Two, so that a search never waits for the book being indexed.
#[derive(Debug)]
struct Connections {
    reader: Mutex<Connection>,
    writer: Mutex<Connection>,
}

/// The blocks to read of one book, by segment, as bytes of its text.
pub type Places = BTreeMap<u32, Vec<Range<usize>>>;

/// What the index knows about one query.
#[derive(Debug, Default)]
pub struct Lookup {
    /// Key and extractor version of each indexed book.
    books: HashMap<String, (i64, u32)>,
    places: HashMap<i64, Places>,
}

impl Lookup {
    /// Where the query may be in this book, maybe nowhere. `None` if the index does not
    /// have this version of its text.
    pub fn places(&self, book_id: &str, extractor_version: u32) -> Option<Places> {
        let (key, indexed) = self.books.get(book_id)?;
        let places = || self.places.get(key).cloned().unwrap_or_default();
        (*indexed == extractor_version).then(places)
    }
}

impl SearchIndex {
    /// Without the file, every search reads the books directly.
    pub(super) fn open(dir: &Path) -> Self {
        Self(connect(&dir.join("search.db")).ok())
    }

    /// Ids of the books in the index.
    pub fn books(&self) -> Vec<String> {
        self.versions().into_keys().collect()
    }

    /// Extractor version of the text of each indexed book.
    pub(crate) fn versions(&self) -> HashMap<String, u32> {
        let books = self.0.as_ref().map(|open| indexed(&lock(&open.reader)));
        let books = books.and_then(Result::ok).unwrap_or_default();
        let version = |(id, (_, version))| (id, version);
        books.into_iter().map(version).collect()
    }

    /// The blocks that have every trigram. `None` if the index cannot tell.
    pub fn look(&self, trigrams: &[String]) -> Option<Lookup> {
        let mut conn = lock(&self.0.as_ref()?.reader);
        look(&mut conn, trigrams).ok()
    }

    /// Indexes the text of a book, in the place of what it had. All or nothing.
    pub(crate) fn add(&self, texts: &Texts, book_id: &str, version: u32) -> Result<(), StoreError> {
        self.write(|tx| {
            delete(tx, book_id)?;
            let sql = "INSERT INTO indexed_books (book_id, extractor_version) VALUES (?1, ?2)";
            tx.execute(sql, params![book_id, version])?;
            let book = tx.last_insert_rowid();
            let mut result = Ok(());
            texts.scan(book_id, |segment, text| {
                result = insert(tx, book, segment, text);
                result.is_ok()
            })?;
            result
        })
    }

    pub(crate) fn remove(&self, book_id: &str) -> Result<(), StoreError> {
        self.write(|tx| delete(tx, book_id))
    }

    /// Whether there is an index to write.
    pub(crate) fn is_open(&self) -> bool {
        self.0.is_some()
    }

    fn write(
        &self,
        change: impl FnOnce(&Transaction) -> Result<(), StoreError>,
    ) -> Result<(), StoreError> {
        let Some(open) = &self.0 else {
            return Ok(());
        };
        let mut conn = lock(&open.writer);
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        change(&tx)?;
        Ok(tx.commit()?)
    }
}

fn connect(path: &Path) -> Result<Connections, StoreError> {
    let writer = open_rebuildable(path, SCHEMA, VERSION)?;
    // Losing the last books in a power cut only means indexing them again.
    writer.execute_batch("PRAGMA synchronous = NORMAL;")?;
    Ok(Connections {
        reader: Mutex::new(Connection::open(path)?),
        writer: Mutex::new(writer),
    })
}

fn indexed(conn: &Connection) -> Result<HashMap<String, (i64, u32)>, StoreError> {
    let mut statement = conn.prepare("SELECT book_id, id, extractor_version FROM indexed_books")?;
    let books = statement.query_map([], |row| Ok((row.get(0)?, (row.get(1)?, row.get(2)?))))?;
    Ok(books.collect::<Result<_, _>>()?)
}

fn look(conn: &mut Connection, trigrams: &[String]) -> Result<Lookup, StoreError> {
    // One transaction: the books and the blocks are of the same moment.
    let tx = conn.transaction()?;
    let mut lookup = Lookup {
        books: indexed(&tx)?,
        ..Lookup::default()
    };
    let sql = "SELECT book, segment, from_byte, to_byte
               FROM blocks_fts JOIN blocks ON blocks.id = blocks_fts.rowid
               WHERE blocks_fts MATCH ?1 ORDER BY blocks.id";
    let mut statement = tx.prepare(sql)?;
    let mut rows = statement.query([every(trigrams)])?;
    while let Some(row) = rows.next()? {
        let (from, to): (i64, i64) = (row.get(2)?, row.get(3)?);
        let range = from.unsigned_abs() as usize..to.unsigned_abs() as usize;
        let book = lookup.places.entry(row.get(0)?).or_default();
        book.entry(row.get(1)?).or_default().push(range);
    }
    Ok(lookup)
}

/// Each trigram as a quoted string, so nothing the user types is index syntax.
fn every(trigrams: &[String]) -> String {
    let quoted = trigrams
        .iter()
        .map(|trigram| format!("\"{}\"", trigram.replace('"', "\"\"")));
    quoted.collect::<Vec<_>>().join(" AND ")
}

fn insert(tx: &Transaction, book: i64, segment: u32, text: &str) -> Result<(), StoreError> {
    let mut place = tx.prepare(
        "INSERT INTO blocks (book, segment, from_byte, to_byte) VALUES (?1, ?2, ?3, ?4)",
    )?;
    let mut words = tx.prepare("INSERT INTO blocks_fts (rowid, text) VALUES (?1, ?2)")?;
    for block in blocks(text) {
        let id = place.insert(params![book, segment, block.from as i64, block.to as i64])?;
        words.execute(params![id, block.folded])?;
    }
    Ok(())
}

/// The blocks go along (ON DELETE CASCADE).
fn delete(tx: &Transaction, book_id: &str) -> Result<(), StoreError> {
    tx.execute(
        "DELETE FROM blocks_fts WHERE rowid IN (SELECT blocks.id FROM blocks
           JOIN indexed_books ON indexed_books.id = blocks.book WHERE book_id = ?1)",
        [book_id],
    )?;
    tx.execute("DELETE FROM indexed_books WHERE book_id = ?1", [book_id])?;
    Ok(())
}
