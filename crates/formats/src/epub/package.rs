//! `META-INF/container.xml` and the package document (OPF).

use std::collections::HashMap;

use quick_xml::events::{BytesStart, Event};
use readyomu_domain::{BookMetadata, FormatError};

use super::{
    paths::{dir_of, resolve},
    xml::{attribute, local_name, push_reference, reader},
};

/// Most manifest items or spine entries: the same bound as zip entries, since
/// each one names a file. Keeps a hostile package from costing hours.
const MAX_ITEMS: usize = 10_000;

/// What the reader needs from the OPF. Hrefs are already entry names.
#[derive(Debug, Default)]
pub struct Package {
    pub metadata: BookMetadata,
    pub manifest: Vec<Item>,
    /// Manifest ids, in reading order.
    pub spine: Vec<String>,
    /// Manifest id of the NCX (EPUB 2).
    pub ncx: Option<String>,
    /// Manifest id from `<meta name="cover">` (EPUB 2).
    pub cover_id: Option<String>,
    /// Position in `manifest` of each id; the first item wins.
    by_id: HashMap<String, usize>,
}

#[derive(Debug, Default)]
pub struct Item {
    pub id: String,
    /// Entry name, or `None` if the href leaves the book.
    pub path: Option<String>,
    pub media_type: String,
    pub properties: String,
}

impl Package {
    pub fn item(&self, id: &str) -> Option<&Item> {
        self.by_id.get(id).map(|&index| &self.manifest[index])
    }

    pub fn item_with_property(&self, property: &str) -> Option<&Item> {
        self.manifest
            .iter()
            .find(|item| item.properties.split_whitespace().any(|p| p == property))
    }
}

/// Entry name of the package document.
pub fn rootfile(container: &str) -> Result<String, FormatError> {
    let mut reader = reader(container);
    loop {
        match reader.read_event() {
            Ok(Event::Start(element) | Event::Empty(element))
                if element.local_name().as_ref() == "rootfile" =>
            {
                let path = attribute(&element, "full-path").unwrap_or_default();
                return resolve("", &path)
                    .map(|(path, _)| path)
                    .ok_or(FormatError::InvalidBook);
            }
            Ok(Event::Eof) | Err(_) => return Err(FormatError::InvalidBook),
            Ok(_) => {}
        }
    }
}

/// Reads the OPF at `opf_path`. Without a `<package>` and a closed `<manifest>`
/// it is not a book.
pub fn parse(opf: &str, opf_path: &str) -> Result<Package, FormatError> {
    let mut parser = Parser {
        package: Package::default(),
        base: dir_of(opf_path).to_owned(),
        field: None,
        text: String::new(),
        complete: false,
    };
    let mut reader = reader(opf);
    loop {
        match reader.read_event() {
            Ok(Event::Start(element)) => parser.start(&element, false),
            Ok(Event::Empty(element)) => parser.start(&element, true),
            Ok(Event::End(element)) => parser.end(element.local_name().as_ref()),
            Ok(Event::Text(content)) => parser.text.push_str(&content.xml10_content()),
            Ok(Event::GeneralRef(reference)) => push_reference(&mut parser.text, &reference),
            Ok(Event::Eof) => break,
            Err(_) => return Err(FormatError::InvalidBook),
            Ok(_) => {}
        }
    }
    if !parser.complete {
        return Err(FormatError::InvalidBook);
    }
    let mut package = parser.package;
    if package.manifest.len() > MAX_ITEMS || package.spine.len() > MAX_ITEMS {
        return Err(FormatError::ArchiveLimitsExceeded);
    }
    for (index, item) in package.manifest.iter().enumerate() {
        package.by_id.entry(item.id.clone()).or_insert(index);
    }
    Ok(package)
}

#[derive(Clone, Copy)]
enum Field {
    Title,
    Author,
    Language,
}

struct Parser {
    package: Package,
    base: String,
    /// Metadata element whose text is being read.
    field: Option<Field>,
    text: String,
    complete: bool,
}

impl Parser {
    fn start(&mut self, element: &BytesStart, empty: bool) {
        match local_name(element).as_str() {
            "title" if !empty => self.read_field(Field::Title),
            "creator" if !empty => self.read_field(Field::Author),
            "language" if !empty => self.read_field(Field::Language),
            "meta" if attribute(element, "name").as_deref() == Some("cover") => {
                self.package.cover_id = attribute(element, "content");
            }
            "item" => self.item(element),
            "itemref" => self.package.spine.extend(attribute(element, "idref")),
            "spine" => self.package.ncx = attribute(element, "toc"),
            _ => {}
        }
    }

    fn read_field(&mut self, field: Field) {
        self.field = Some(field);
        self.text.clear();
    }

    fn end(&mut self, name: &str) {
        match name {
            "title" | "creator" | "language" => self.save_field(),
            "manifest" => self.complete = true,
            _ => {}
        }
    }

    /// Keeps only the first of each field.
    fn save_field(&mut self) {
        let Some(field) = self.field.take() else {
            return;
        };
        let value = self.text.split_whitespace().collect::<Vec<_>>().join(" ");
        let metadata = &mut self.package.metadata;
        let slot = match field {
            Field::Title => &mut metadata.title,
            Field::Author => &mut metadata.author,
            Field::Language => &mut metadata.language,
        };
        if slot.is_none() && !value.is_empty() {
            *slot = Some(value);
        }
    }

    fn item(&mut self, element: &BytesStart) {
        let href = attribute(element, "href").unwrap_or_default();
        self.package.manifest.push(Item {
            id: attribute(element, "id").unwrap_or_default(),
            path: resolve(&self.base, &href).map(|(path, _)| path),
            media_type: attribute(element, "media-type").unwrap_or_default(),
            properties: attribute(element, "properties").unwrap_or_default(),
        });
    }
}
