//! XML helpers shared by the package, the table of contents and the chapters.

use quick_xml::{
    Reader,
    events::{BytesRef, BytesStart},
};

use crate::decode_text;

/// XHTML is UTF-8 or UTF-16 (EPUB rule); the BOM tells which.
pub fn decode(bytes: &[u8]) -> String {
    let text = match bytes {
        [0xEF, 0xBB, 0xBF, ..] | [0xFF, 0xFE, ..] | [0xFE, 0xFF, ..] => decode_text(bytes),
        _ => String::from_utf8_lossy(bytes).into_owned(),
    };
    text.trim_start_matches('\u{FEFF}').to_owned()
}

/// A forgiving reader: book files are often not quite valid XML.
pub fn reader(text: &str) -> Reader<&[u8]> {
    let mut reader = Reader::from_str(text);
    let config = reader.config_mut();
    config.check_end_names = false;
    config.allow_unmatched_ends = true;
    reader
}

/// Value of the attribute whose local name is `name` (any prefix).
pub fn attribute(element: &BytesStart, name: &str) -> Option<String> {
    element
        .attributes()
        .with_checks(false)
        .flatten()
        .find(|attribute| attribute.key.local_name().as_ref() == name)
        .map(
            |attribute| match attribute.normalized_value(quick_xml::XmlVersion::Implicit1_0) {
                Ok(value) => value.into_owned(),
                Err(_) => attribute.value.clone().into_owned(),
            },
        )
}

pub fn local_name(element: &BytesStart) -> String {
    element.local_name().as_ref().to_owned()
}

/// `&#233;`, `&amp;` and the HTML entities books use most; an unknown one stays as written.
pub fn push_reference(out: &mut String, reference: &BytesRef) {
    if let Ok(Some(character)) = reference.resolve_char_ref() {
        out.push(character);
        return;
    }
    let name = reference.xml10_content();
    match named_entity(&name) {
        Some(character) => out.push(character),
        None => {
            out.push('&');
            out.push_str(&name);
            out.push(';');
        }
    }
}

fn named_entity(name: &str) -> Option<char> {
    let character = match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => '\u{A0}',
        "shy" => '\u{AD}',
        "ndash" => '–',
        "mdash" => '—',
        "hellip" => '…',
        "lsquo" => '‘',
        "rsquo" => '’',
        "sbquo" => '‚',
        "ldquo" => '“',
        "rdquo" => '”',
        "bdquo" => '„',
        "laquo" => '«',
        "raquo" => '»',
        "middot" => '·',
        "bull" => '•',
        "deg" => '°',
        "copy" => '©',
        "reg" => '®',
        "trade" => '™',
        "sect" => '§',
        "para" => '¶',
        "ordf" => 'ª',
        "ordm" => 'º',
        "iexcl" => '¡',
        "iquest" => '¿',
        "times" => '×',
        "euro" => '€',
        _ => return latin_letter(name),
    };
    Some(character)
}

/// `aacute`, `Ccedil`, `otilde`...: a letter plus the name of its accent.
fn latin_letter(name: &str) -> Option<char> {
    const ACCENTS: [(&str, &str, &str); 6] = [
        ("grave", "AEIOU", "ÀÈÌÒÙ"),
        ("acute", "AEIOUY", "ÁÉÍÓÚÝ"),
        ("circ", "AEIOU", "ÂÊÎÔÛ"),
        ("tilde", "ANO", "ÃÑÕ"),
        ("uml", "AEIOUY", "ÄËÏÖÜŸ"),
        ("cedil", "C", "Ç"),
    ];
    let mut chars = name.chars();
    let letter = chars.next()?;
    let accent = chars.as_str();
    let (_, plain, marked) = ACCENTS.iter().find(|(name, ..)| *name == accent)?;
    let index = plain.find(letter.to_ascii_uppercase())?;
    let upper = marked.chars().nth(index)?;
    if letter.is_ascii_uppercase() {
        Some(upper)
    } else {
        upper.to_lowercase().next()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accented_letters() {
        for (name, expected) in [
            ("aacute", 'á'),
            ("Ccedil", 'Ç'),
            ("otilde", 'õ'),
            ("yuml", 'ÿ'),
            ("Eacute", 'É'),
        ] {
            assert_eq!(named_entity(name), Some(expected), "{name}");
        }
        assert_eq!(named_entity("xacute"), None);
        assert_eq!(named_entity("aring"), None);
        assert_eq!(named_entity(""), None);
    }

    #[test]
    fn decode_handles_bom() {
        assert_eq!(decode(b"\xEF\xBB\xBF<a/>"), "<a/>");
        assert_eq!(decode(b"\xFF\xFE<\x00a\x00/\x00>\x00"), "<a/>");
        assert_eq!(decode(b"<a>\xFF</a>"), "<a>\u{FFFD}</a>");
    }
}
