use readyomu_domain::{BookFormat, ExtractedBook, FormatError, FormatReader};

/// Plain text. The whole file is one segment, and the offset counts in it.
pub struct TxtReader;

impl TxtReader {
    pub const MAX_FILE_SIZE: u64 = 64 * 1024 * 1024;
}

impl FormatReader for TxtReader {
    fn format(&self) -> BookFormat {
        BookFormat::Txt
    }

    fn extractor_version(&self) -> u32 {
        1
    }

    fn max_file_size(&self) -> u64 {
        Self::MAX_FILE_SIZE
    }

    fn detect(&self, _file_name: &str, _head: &[u8]) -> bool {
        false // TDD: not implemented yet
    }

    fn read(&self, _bytes: &[u8]) -> Result<ExtractedBook, FormatError> {
        Err(FormatError::InvalidBook) // TDD: not implemented yet
    }
}

/// Text in UTF-8 or UTF-16, with or without BOM; anything else is read as Windows-1252.
pub fn decode_text(bytes: &[u8]) -> String {
    let _ = bytes;
    String::new() // TDD: not implemented yet
}
