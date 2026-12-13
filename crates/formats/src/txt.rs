use readyomu_domain::{BookFormat, ExtractedBook, FormatError, FormatReader, TextSegment};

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

    /// A text file has no signature, so only the name tells.
    fn detect(&self, file_name: &str, _head: &[u8]) -> bool {
        crate::has_extension(file_name, "txt")
    }

    /// No title: the importer takes it from the file name.
    fn read(&self, bytes: &[u8]) -> Result<ExtractedBook, FormatError> {
        if bytes.len() as u64 > Self::MAX_FILE_SIZE {
            return Err(FormatError::FileTooLarge);
        }
        let text = decode_text(bytes);
        Ok(ExtractedBook {
            segments: vec![TextSegment {
                href: None,
                text,
                needs_ocr: false,
            }],
            ..ExtractedBook::default()
        })
    }
}

/// Text in UTF-8 or UTF-16, with or without BOM. Anything else is read as
/// Windows-1252, the most common legacy encoding of Portuguese, Spanish and
/// English text files; no crate needed for one table.
pub fn decode_text(bytes: &[u8]) -> String {
    match bytes {
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        [0xFF, 0xFE, rest @ ..] => decode_utf16(rest, u16::from_le_bytes),
        [0xFE, 0xFF, rest @ ..] => decode_utf16(rest, u16::from_be_bytes),
        _ => match std::str::from_utf8(bytes) {
            Ok(text) => text.to_owned(),
            Err(_) => match utf16_without_bom(bytes) {
                Some(from_bytes) => decode_utf16(bytes, from_bytes),
                None => decode_windows_1252(bytes),
            },
        },
    }
}

fn decode_utf16(bytes: &[u8], from_bytes: fn([u8; 2]) -> u16) -> String {
    let units = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| from_bytes(*pair));
    char::decode_utf16(units)
        .map(|unit| unit.unwrap_or(char::REPLACEMENT_CHARACTER))
        .collect()
}

/// Latin text in UTF-16 has a zero in every other byte: odd ones in little
/// endian, even ones in big endian. Needs a clear majority to decide.
fn utf16_without_bom(bytes: &[u8]) -> Option<fn([u8; 2]) -> u16> {
    let pairs = bytes.len() / 2;
    if pairs < 2 || !bytes.len().is_multiple_of(2) {
        return None;
    }
    let zeros_at = |parity| {
        bytes
            .iter()
            .skip(parity)
            .step_by(2)
            .filter(|b| **b == 0)
            .count()
    };
    let (even, odd) = (zeros_at(0), zeros_at(1));
    if odd * 3 >= pairs * 2 && even == 0 {
        Some(u16::from_le_bytes)
    } else if even * 3 >= pairs * 2 && odd == 0 {
        Some(u16::from_be_bytes)
    } else {
        None
    }
}

/// 0x80 to 0x9F differ from Latin-1; the five undefined ones become U+FFFD.
const WINDOWS_1252_HIGH: [char; 32] = [
    '€', '\u{FFFD}', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\u{FFFD}', 'Ž',
    '\u{FFFD}', '\u{FFFD}', '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\u{FFFD}',
    'ž', 'Ÿ',
];

fn decode_windows_1252(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|&byte| match byte {
            0x80..=0x9F => WINDOWS_1252_HIGH[usize::from(byte - 0x80)],
            _ => char::from(byte),
        })
        .collect()
}
