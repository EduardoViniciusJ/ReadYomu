//! The TXT reader and its encoding detection.

use readyomu_domain::{ExtractedBook, FormatError, FormatReader, TextSegment};
use readyomu_formats::{TxtReader, decode_text};

const TEXT: &str = "Coração <script>alert(1)</script>\nfim";

fn utf16(text: &str, big_endian: bool, bom: bool) -> Vec<u8> {
    let units = bom.then_some(0xFEFF).into_iter().chain(text.encode_utf16());
    units
        .flat_map(|unit| {
            if big_endian {
                unit.to_be_bytes()
            } else {
                unit.to_le_bytes()
            }
        })
        .collect()
}

#[test]
fn detects_txt_by_name() {
    assert!(TxtReader.detect("notas.txt", b"anything"));
    assert!(TxtReader.detect("NOTAS.TXT", b""));
    assert!(!TxtReader.detect("book.epub", b"PK\x03\x04"));
    assert!(!TxtReader.detect("txt", b""));
}

#[test]
fn whole_file_is_one_segment_and_html_stays_text() {
    let book = TxtReader.read(TEXT.as_bytes()).expect("TXT is read");
    assert_eq!(
        book,
        ExtractedBook {
            segments: vec![TextSegment {
                href: None,
                text: TEXT.into(),
                needs_ocr: false,
            }],
            ..ExtractedBook::default()
        }
    );
}

#[test]
fn utf8_with_and_without_bom() {
    assert_eq!(decode_text(TEXT.as_bytes()), TEXT);
    let with_bom = [b"\xEF\xBB\xBF".as_slice(), TEXT.as_bytes()].concat();
    assert_eq!(decode_text(&with_bom), TEXT);
}

#[test]
fn utf16_with_bom_in_both_byte_orders() {
    assert_eq!(decode_text(&utf16(TEXT, false, true)), TEXT);
    assert_eq!(decode_text(&utf16(TEXT, true, true)), TEXT);
}

#[test]
fn utf16_without_bom_is_recognized_by_its_zero_bytes() {
    assert_eq!(decode_text(&utf16(TEXT, false, false)), TEXT);
    assert_eq!(decode_text(&utf16(TEXT, true, false)), TEXT);
}

#[test]
fn utf16_txt_is_read_as_a_book() {
    let book = TxtReader.read(&utf16(TEXT, false, true)).unwrap();
    assert_eq!(book.segments[0].text, TEXT);
}

#[test]
fn other_bytes_fall_back_to_windows_1252() {
    // "Coração – “ok”" as saved by old Windows editors.
    let bytes = b"Cora\xE7\xE3o \x96 \x93ok\x94";
    assert_eq!(decode_text(bytes), "Coração \u{2013} \u{201C}ok\u{201D}");
}

#[test]
fn empty_file_is_an_empty_segment() {
    let book = TxtReader.read(b"").unwrap();
    assert_eq!(book.segments, [TextSegment::default()]);
}

#[test]
fn file_larger_than_the_limit_is_refused() {
    let bytes = vec![b'a'; TxtReader::MAX_FILE_SIZE as usize + 1];
    assert_eq!(TxtReader.read(&bytes), Err(FormatError::FileTooLarge));
}
