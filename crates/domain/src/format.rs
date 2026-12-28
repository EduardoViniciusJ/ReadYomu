//! What a file reader gives back. The readers live in `readyomu-formats`;
//! here are only the contract and its plain types.

use crate::BookFormat;

/// Reads one file format. A reader works on bytes already in memory, so it does
/// no disk IO and never turns a name found inside a book into a disk path.
pub trait FormatReader: Send + Sync {
    fn format(&self) -> BookFormat;

    /// Bumped when the extracted text changes, so old books are extracted again.
    fn extractor_version(&self) -> u32;

    /// Largest file this reader accepts, in bytes.
    fn max_file_size(&self) -> u64;

    /// Whether the file looks like this format, from its name and first bytes.
    fn detect(&self, file_name: &str, head: &[u8]) -> bool;

    /// Metadata, cover, table of contents and text. Never changes the bytes.
    fn read(&self, bytes: &[u8]) -> Result<ExtractedBook, FormatError>;
}

/// The first reader that recognizes the file.
pub fn pick_reader<'a>(
    readers: &'a [Box<dyn FormatReader>],
    file_name: &str,
    head: &[u8],
) -> Option<&'a dyn FormatReader> {
    readers
        .iter()
        .map(|reader| &**reader)
        .find(|reader| reader.detect(file_name, head))
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ExtractedBook {
    pub metadata: BookMetadata,
    pub cover: Option<Cover>,
    pub toc: Vec<TocItem>,
    /// In reading order: segment `n` of a position is `segments[n]`.
    pub segments: Vec<TextSegment>,
    /// Pages of a PDF; `None` in formats without fixed pages.
    pub page_count: Option<u32>,
}

/// Each field is `None` when the file does not say.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BookMetadata {
    pub title: Option<String>,
    pub author: Option<String>,
    pub language: Option<String>,
}

/// A cover image, only in raster formats a page can show without scripts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cover {
    pub kind: ImageKind,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageKind {
    Jpeg,
    Png,
    Gif,
    Webp,
}

impl ImageKind {
    pub const fn extension(self) -> &'static str {
        match self {
            Self::Jpeg => "jpg",
            Self::Png => "png",
            Self::Gif => "gif",
            Self::Webp => "webp",
        }
    }

    pub fn from_extension(extension: &str) -> Option<Self> {
        [Self::Jpeg, Self::Png, Self::Gif, Self::Webp]
            .into_iter()
            .find(|kind| kind.extension() == extension)
    }

    /// Recognizes the image by its first bytes, never by its name.
    pub fn sniff(bytes: &[u8]) -> Option<Self> {
        match bytes {
            [0xFF, 0xD8, 0xFF, ..] => Some(Self::Jpeg),
            [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, ..] => Some(Self::Png),
            [b'G', b'I', b'F', b'8', b'7' | b'9', b'a', ..] => Some(Self::Gif),
            [
                b'R',
                b'I',
                b'F',
                b'F',
                _,
                _,
                _,
                _,
                b'W',
                b'E',
                b'B',
                b'P',
                ..,
            ] => Some(Self::Webp),
            _ => None,
        }
    }
}

/// A piece of the book: an EPUB chapter (spine item), a PDF page or a whole TXT.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TextSegment {
    /// Internal file, EPUB only.
    pub href: Option<String>,
    pub text: String,
    /// A PDF page that is only a picture: its text needs OCR.
    pub needs_ocr: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TocItem {
    /// Level in the tree, from 0.
    pub depth: u32,
    pub title: String,
    pub segment: u32,
    /// Anchor inside the chapter, EPUB only.
    pub fragment: Option<String>,
}

/// Why a file was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FormatError {
    FileTooLarge,
    /// Too many entries, too much data once decompressed, or a zip bomb.
    ArchiveLimitsExceeded,
    /// An entry name that could escape a folder: `../`, absolute, `\`.
    UnsafeEntryName,
    DrmProtected,
    /// Not a valid file of this format.
    InvalidBook,
    /// The PDF asks for a password.
    PasswordProtected,
    /// More pages than the reader accepts.
    TooManyPages,
    /// Reading took longer than the reader allows.
    TimedOut,
    /// The PDFium library is not where the app expects it.
    EngineMissing,
}

impl FormatError {
    /// Stable code the interface translates. Never rename one.
    pub const fn code(self) -> &'static str {
        match self {
            Self::FileTooLarge => "file_too_large",
            Self::ArchiveLimitsExceeded => "archive_limits_exceeded",
            Self::UnsafeEntryName => "unsafe_entry_name",
            Self::DrmProtected => "drm_protected",
            Self::InvalidBook => "invalid_book",
            Self::PasswordProtected => "password_protected",
            Self::TooManyPages => "too_many_pages",
            Self::TimedOut => "read_timed_out",
            Self::EngineMissing => "pdf_engine_missing",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fake(BookFormat, &'static str);

    impl FormatReader for Fake {
        fn format(&self) -> BookFormat {
            self.0
        }
        fn extractor_version(&self) -> u32 {
            1
        }
        fn max_file_size(&self) -> u64 {
            1
        }
        fn detect(&self, file_name: &str, _head: &[u8]) -> bool {
            file_name.ends_with(self.1)
        }
        fn read(&self, _bytes: &[u8]) -> Result<ExtractedBook, FormatError> {
            Err(FormatError::InvalidBook)
        }
    }

    #[test]
    fn the_first_reader_that_recognizes_the_file_is_picked() {
        let readers: Vec<Box<dyn FormatReader>> = vec![
            Box::new(Fake(BookFormat::Epub, ".epub")),
            Box::new(Fake(BookFormat::Txt, ".txt")),
        ];
        let pick = |name| pick_reader(&readers, name, b"").map(|reader| reader.format());
        assert_eq!(pick("book.txt"), Some(BookFormat::Txt));
        assert_eq!(pick("book.epub"), Some(BookFormat::Epub));
        assert_eq!(pick("book.pdf"), None);
    }

    #[test]
    fn images_are_recognized_by_their_bytes() {
        let webp = b"RIFF\x00\x00\x00\x00WEBPVP8 ";
        assert_eq!(ImageKind::sniff(b"\xFF\xD8\xFF\xE0"), Some(ImageKind::Jpeg));
        assert_eq!(
            ImageKind::sniff(b"\x89PNG\r\n\x1A\n...."),
            Some(ImageKind::Png)
        );
        assert_eq!(ImageKind::sniff(b"GIF89a"), Some(ImageKind::Gif));
        assert_eq!(ImageKind::sniff(webp), Some(ImageKind::Webp));
        // SVG can carry scripts, so it is never a cover.
        assert_eq!(
            ImageKind::sniff(b"<svg xmlns='http://www.w3.org/2000/svg'/>"),
            None
        );
        assert_eq!(ImageKind::sniff(b""), None);
    }

    #[test]
    fn error_codes_are_stable() {
        let codes = [
            (FormatError::FileTooLarge, "file_too_large"),
            (
                FormatError::ArchiveLimitsExceeded,
                "archive_limits_exceeded",
            ),
            (FormatError::UnsafeEntryName, "unsafe_entry_name"),
            (FormatError::DrmProtected, "drm_protected"),
            (FormatError::InvalidBook, "invalid_book"),
            (FormatError::PasswordProtected, "password_protected"),
            (FormatError::TooManyPages, "too_many_pages"),
            (FormatError::TimedOut, "read_timed_out"),
            (FormatError::EngineMissing, "pdf_engine_missing"),
        ];
        for (error, code) in codes {
            assert_eq!(error.code(), code);
        }
    }
}
