//! The zip, opened in memory with limits against zip bombs and hostile names.

use std::io::{Cursor, Read};

use readyomu_domain::FormatError;
use zip::{ZipArchive, result::ZipError};

use super::paths::is_safe_entry_name;

/// Far above real books: a large illustrated EPUB has a few thousand entries.
const MAX_ENTRIES: usize = 10_000;
/// Sum of the sizes every entry claims once decompressed.
const MAX_TOTAL_SIZE: u64 = 2 * 1024 * 1024 * 1024;
/// Text (XHTML, OPF, NCX) larger than this is not a chapter.
pub const MAX_XML_SIZE: u64 = 32 * 1024 * 1024;
/// Decompressed bytes the import may read in all, whatever the entries claim.
const MAX_READ_TOTAL: u64 = 512 * 1024 * 1024;
/// Real XHTML compresses about 3 to 10 times; a bomb, hundreds of times.
const MAX_RATIO: u64 = 100;
/// The ratio only counts for entries larger than this.
const RATIO_FROM_SIZE: u64 = 1024 * 1024;

pub struct Archive<'a> {
    zip: ZipArchive<Cursor<&'a [u8]>>,
    read_left: u64,
}

/// Facts of an entry taken from the central directory, before reading it.
struct EntryInfo {
    name_is_safe: bool,
    size: u64,
    compressed: u64,
    encrypted: bool,
}

impl<'a> Archive<'a> {
    /// Opens the zip and checks every entry before anything is read.
    pub fn open(bytes: &'a [u8]) -> Result<Self, FormatError> {
        let zip = ZipArchive::new(Cursor::new(bytes)).map_err(|_| FormatError::InvalidBook)?;
        let mut archive = Self {
            zip,
            read_left: MAX_READ_TOTAL,
        };
        archive.check_entries()?;
        Ok(archive)
    }

    fn check_entries(&mut self) -> Result<(), FormatError> {
        if self.zip.len() > MAX_ENTRIES {
            return Err(FormatError::ArchiveLimitsExceeded);
        }
        let mut total: u64 = 0;
        for index in 0..self.zip.len() {
            let entry = self.info(index)?;
            if !entry.name_is_safe {
                return Err(FormatError::UnsafeEntryName);
            }
            if entry.encrypted {
                return Err(FormatError::DrmProtected);
            }
            total = total.saturating_add(entry.size);
            let ratio = entry.size / entry.compressed.max(1);
            if total > MAX_TOTAL_SIZE || (entry.size > RATIO_FROM_SIZE && ratio > MAX_RATIO) {
                return Err(FormatError::ArchiveLimitsExceeded);
            }
        }
        Ok(())
    }

    fn info(&mut self, index: usize) -> Result<EntryInfo, FormatError> {
        let entry = self
            .zip
            .by_index_raw(index)
            .map_err(|_| FormatError::InvalidBook)?;
        let name = String::from_utf8_lossy(entry.name_raw());
        Ok(EntryInfo {
            name_is_safe: is_safe_entry_name(&name),
            size: entry.size(),
            compressed: entry.compressed_size(),
            encrypted: entry.encrypted(),
        })
    }

    pub fn contains(&self, name: &str) -> bool {
        self.zip.index_for_name(name).is_some()
    }

    /// The decompressed entry, or `None` if there is no such entry. Reads at most
    /// `limit` bytes, whatever size the entry claims.
    pub fn read(&mut self, name: &str, limit: u64) -> Result<Option<Vec<u8>>, FormatError> {
        let entry = match self.zip.by_name(name) {
            Ok(entry) => entry,
            Err(ZipError::FileNotFound) => return Ok(None),
            Err(_) => return Err(FormatError::InvalidBook),
        };
        let limit = limit.min(self.read_left);
        let mut bytes = Vec::new();
        entry
            .take(limit + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| FormatError::InvalidBook)?;
        if bytes.len() as u64 > limit {
            return Err(FormatError::ArchiveLimitsExceeded);
        }
        self.read_left -= bytes.len() as u64;
        Ok(Some(bytes))
    }
}
