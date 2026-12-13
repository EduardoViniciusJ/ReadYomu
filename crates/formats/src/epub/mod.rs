use readyomu_domain::{BookFormat, ExtractedBook, FormatError, FormatReader};

/// EPUB 2 and 3. Reads the zip in memory and never writes any of it to disk.
pub struct EpubReader;

impl EpubReader {
    pub const MAX_FILE_SIZE: u64 = 512 * 1024 * 1024;
}

impl FormatReader for EpubReader {
    fn format(&self) -> BookFormat {
        BookFormat::Epub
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
