//! Hands the files of a book to the reader. The interface only names the book and
//! a file inside it; the path on disk is always built here.

use std::{
    fs::{self, File},
    io::{BufReader, Read, Seek, SeekFrom},
    path::Path,
};

use readyomu_domain::{BookFormat, FormatError, ImageKind};
use readyomu_formats::{EpubFiles, OpeningParagraph, TxtReader, txt_opening};
use serde::Serialize;

use crate::import::{cover_paths, original_path};
use crate::library::find;
use crate::store::{Book, Store};

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// Most bytes of a PDF in one answer.
const MAX_RANGE: u64 = 4 * 1024 * 1024;
/// Of a TXT, to show how it starts: a few times what fits in a cover.
const OPENING_BYTES: u64 = 16 * 1024;
const NO_COVER: &str = "book_cover_missing";
const WRONG_FORMAT: &str = "wrong_format";
const INVALID_PATH: &str = "invalid_path";
const INVALID_RANGE: &str = "invalid_range";
const UNREADABLE: &str = "file_unreadable";

#[derive(Debug, Serialize)]
pub struct BookFile {
    path: String,
    size: u64,
}

/// The files inside an EPUB. Empty for a PDF or a TXT, which are a single file.
pub fn list(store: &Store, library: &Path, id: &str) -> Result<Vec<BookFile>> {
    let book = find(store, id)?;
    if book.format != BookFormat::Epub {
        return Ok(Vec::new());
    }
    let files = open_epub(library, &book)?.list();
    let files = files.map_err(FormatError::code)?.into_iter();
    Ok(files.map(|(path, size)| BookFile { path, size }).collect())
}

/// One file inside an EPUB, or a whole TXT when `path` is empty.
pub fn read(store: &Store, library: &Path, id: &str, path: &str) -> Result<Vec<u8>> {
    let book = find(store, id)?;
    match (book.format, path) {
        (BookFormat::Pdf, _) | (BookFormat::Epub, "") => Err(WRONG_FORMAT),
        (BookFormat::Epub, _) => {
            let file = open_epub(library, &book)?.read(path);
            file.map_err(FormatError::code)?.ok_or(INVALID_PATH)
        }
        (BookFormat::Txt, "") => read_txt(library, &book),
        (BookFormat::Txt, _) => Err(INVALID_PATH),
    }
}

/// Bytes `[begin, end)` of a PDF, fewer at the end of the file, after the size of
/// the whole file (8 bytes, little-endian).
pub fn read_range(
    store: &Store,
    library: &Path,
    id: &str,
    begin: i64,
    end: i64,
) -> Result<Vec<u8>> {
    let book = find(store, id)?;
    if book.format != BookFormat::Pdf {
        return Err(WRONG_FORMAT);
    }
    let begin = u64::try_from(begin).map_err(|_| INVALID_RANGE)?;
    let end = u64::try_from(end).map_err(|_| INVALID_RANGE)?;
    let length = end.checked_sub(begin).ok_or(INVALID_RANGE)?;
    if length > MAX_RANGE {
        return Err(INVALID_RANGE);
    }
    let mut file = open(library, &book)?;
    let size = file.metadata().map_err(|_| UNREADABLE)?.len();
    if begin > size {
        return Err(INVALID_RANGE);
    }
    file.seek(SeekFrom::Start(begin)).map_err(|_| UNREADABLE)?;
    let mut answer = size.to_le_bytes().to_vec();
    let read = file.take(length).read_to_end(&mut answer);
    read.map_err(|_| UNREADABLE)?;
    Ok(answer)
}

/// The cover the import kept. The interface draws one when this fails.
pub fn read_cover(store: &Store, library: &Path, id: &str) -> Result<Vec<u8>> {
    let book = find(store, id)?;
    if !book.has_cover {
        return Err(NO_COVER);
    }
    let bytes = cover_paths(library, &book.id).find_map(|path| fs::read(path).ok());
    // The bytes say it is a picture, not the name.
    let picture = bytes.filter(|bytes| ImageKind::sniff(bytes).is_some());
    picture.ok_or(NO_COVER)
}

/// A paragraph of the sheet drawn as the cover.
#[derive(Debug, Serialize)]
pub struct OpeningText {
    heading: bool,
    text: String,
}

impl From<OpeningParagraph> for OpeningText {
    fn from(OpeningParagraph { heading, text }: OpeningParagraph) -> Self {
        Self { heading, text }
    }
}

/// The first page of a book without a cover. A PDF always has a picture of its own.
pub fn read_opening(store: &Store, library: &Path, id: &str) -> Result<Vec<OpeningText>> {
    let book = find(store, id)?;
    let opening = match book.format {
        BookFormat::Pdf => return Err(WRONG_FORMAT),
        BookFormat::Epub => {
            let opening = open_epub(library, &book)?.opening();
            opening.map_err(FormatError::code)?
        }
        BookFormat::Txt => {
            let mut start = Vec::new();
            let mut file = open(library, &book)?.take(OPENING_BYTES);
            file.read_to_end(&mut start).map_err(|_| UNREADABLE)?;
            txt_opening(&start)
        }
    };
    Ok(opening.into_iter().map(OpeningText::from).collect())
}

fn open(library: &Path, book: &Book) -> Result<File> {
    File::open(original_path(library, &book.id, book.format)).map_err(|_| "book_file_missing")
}

fn open_epub(library: &Path, book: &Book) -> Result<EpubFiles<BufReader<File>>> {
    let file = BufReader::new(open(library, book)?);
    EpubFiles::open(file).map_err(FormatError::code)
}

fn read_txt(library: &Path, book: &Book) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut file = open(library, book)?.take(TxtReader::MAX_FILE_SIZE + 1);
    file.read_to_end(&mut bytes).map_err(|_| UNREADABLE)?;
    if bytes.len() as u64 > TxtReader::MAX_FILE_SIZE {
        return Err(FormatError::FileTooLarge.code());
    }
    Ok(bytes)
}
