use std::io::{Read, Seek};

use readyomu_domain::{FormatError, PageMark};
use zip::{ZipArchive, result::ZipError};

use crate::OpeningParagraph;

/// The files inside an EPUB, for the reader to show. Unlike the import, it reads
/// straight from the file on disk, one entry at a time.
pub struct EpubFiles<R>(ZipArchive<R>);

impl<R: Read + Seek> EpubFiles<R> {
    /// Far above a real page, font or picture.
    pub const MAX_ENTRY_SIZE: u64 = 64 * 1024 * 1024;

    pub fn open(file: R) -> Result<Self, FormatError> {
        let zip = ZipArchive::new(file).map_err(|_| FormatError::InvalidBook)?;
        Ok(Self(zip))
    }

    /// Name and decompressed size of every file, as the zip claims them.
    pub fn list(&mut self) -> Result<Vec<(String, u64)>, FormatError> {
        let mut files = Vec::with_capacity(self.0.len());
        for index in 0..self.0.len() {
            let entry = self.0.by_index_raw(index);
            let entry = entry.map_err(|_| FormatError::InvalidBook)?;
            // No page can point to a name that is not valid text.
            if let Ok(name) = entry.name()
                && entry.is_file()
            {
                files.push((name.into_owned(), entry.size()));
            }
        }
        Ok(files)
    }

    /// The decompressed file, or `None` if the EPUB has no file with this name.
    /// Reads at most `MAX_ENTRY_SIZE`, whatever size the entry claims.
    pub fn read(&mut self, name: &str) -> Result<Option<Vec<u8>>, FormatError> {
        let bytes = self.read_start(name, Self::MAX_ENTRY_SIZE + 1)?;
        if bytes
            .as_ref()
            .is_some_and(|bytes| bytes.len() as u64 > Self::MAX_ENTRY_SIZE)
        {
            return Err(FormatError::FileTooLarge);
        }
        Ok(bytes)
    }

    /// The first `limit` bytes of the decompressed file, or all of them if it is smaller.
    fn read_start(&mut self, name: &str, limit: u64) -> Result<Option<Vec<u8>>, FormatError> {
        let entry = match self.0.by_name(name) {
            Ok(entry) => entry,
            Err(ZipError::FileNotFound) => return Ok(None),
            Err(_) => return Err(FormatError::InvalidBook),
        };
        let mut bytes = Vec::new();
        entry
            .take(limit)
            .read_to_end(&mut bytes)
            .map_err(|_| FormatError::InvalidBook)?;
        Ok(Some(bytes))
    }

    /// How the first chapter with text starts; empty if no chapter near the start has any.
    pub fn opening(&mut self) -> Result<Vec<OpeningParagraph>, FormatError> {
        super::opening::read(&mut |name, limit| self.read_start(name, limit))
    }

    /// Publisher and year, from the package document.
    pub fn imprint(&mut self) -> Result<super::Imprint, FormatError> {
        super::imprint::read(&mut |name| self.read(name))
    }

    /// Where the elements named by `(segment, id)` start in the text of their chapters.
    pub fn anchors(&mut self, wanted: &[(u32, &str)]) -> Result<Vec<Option<u32>>, FormatError> {
        super::pages::anchors(&mut |name| self.read(name), wanted)
    }

    /// The pages the publisher printed, from the `page-list` of the EPUB 3 `nav` or the
    /// `pageList` of the NCX; empty if the book has none.
    pub fn page_marks(&mut self) -> Result<Vec<PageMark>, FormatError> {
        super::pages::marks(&mut |name| self.read(name))
    }
}
