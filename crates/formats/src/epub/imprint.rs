//! Who published the book and when, from the OPF, for its reference.

use quick_xml::events::{BytesStart, Event};
use readyomu_domain::{FormatError, MAX_CITATION_FIELD_UNITS};

use super::{
    archive::MAX_XML_SIZE,
    package,
    pages::ReadEntry,
    xml::{self, attribute, local_name, push_reference},
};

/// What the file says, to be checked by the user: the date may be of the e-book.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Imprint {
    pub publisher: Option<String>,
    pub year: Option<u16>,
}

/// A year before this is a placeholder, not a date.
const FIRST_YEAR: u16 = 1000;

pub fn read(entry: &mut ReadEntry) -> Result<Imprint, FormatError> {
    let mut text = |path: &str| -> Result<String, FormatError> {
        let bytes = entry(path)?.ok_or(FormatError::InvalidBook)?;
        if bytes.len() as u64 > MAX_XML_SIZE {
            return Err(FormatError::ArchiveLimitsExceeded);
        }
        Ok(xml::decode(&bytes))
    };
    let opf_path = package::rootfile(&text("META-INF/container.xml")?)?;
    parse(&text(&opf_path)?)
}

#[derive(Clone, Copy)]
enum Field {
    Publisher,
    Date,
}

/// The first publisher, and the first date that is of the publication.
fn parse(opf: &str) -> Result<Imprint, FormatError> {
    let mut imprint = Imprint::default();
    let mut field = None;
    let mut text = String::new();
    let mut reader = xml::reader(opf);
    loop {
        match reader.read_event() {
            Ok(Event::Start(element)) => {
                field = field_of(&element);
                text.clear();
            }
            Ok(Event::Text(content)) => text.push_str(&content.xml10_content()),
            Ok(Event::GeneralRef(reference)) => push_reference(&mut text, &reference),
            Ok(Event::End(_)) => {
                if let Some(field) = field.take() {
                    keep(&mut imprint, field, &text);
                }
            }
            Ok(Event::Eof) => return Ok(imprint),
            Err(_) => return Err(FormatError::InvalidBook),
            Ok(_) => {}
        }
    }
}

fn field_of(element: &BytesStart) -> Option<Field> {
    match local_name(element).as_str() {
        "publisher" => Some(Field::Publisher),
        // EPUB 2 may also say when the file was changed or converted.
        "date" => match attribute(element, "event").as_deref() {
            None | Some("publication" | "original-publication") => Some(Field::Date),
            Some(_) => None,
        },
        _ => None,
    }
}

fn keep(imprint: &mut Imprint, field: Field, text: &str) {
    let value = text.split_whitespace().collect::<Vec<_>>().join(" ");
    match field {
        Field::Publisher => {
            let fits = value.encode_utf16().count() <= MAX_CITATION_FIELD_UNITS;
            let plain = !value.chars().any(char::is_control);
            if imprint.publisher.is_none() && !value.is_empty() && fits && plain {
                imprint.publisher = Some(value);
            }
        }
        Field::Date => imprint.year = imprint.year.or_else(|| year(&value)),
    }
}

/// The year of "2019" or "2019-03-01...".
fn year(date: &str) -> Option<u16> {
    let (year, rest) = date.split_at_checked(4)?;
    let whole = rest.is_empty() || rest.starts_with('-');
    let digits = year.bytes().all(|byte| byte.is_ascii_digit());
    let year: u16 = year.parse().ok()?;
    (whole && digits && year >= FIRST_YEAR).then_some(year)
}
