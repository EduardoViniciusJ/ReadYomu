//! The first page of an EPUB as plain text: what is shown as the cover of a book
//! without one. Reads the package and the start of a few chapters, never the whole book.

use quick_xml::events::Event;
use readyomu_domain::FormatError;

use super::{
    archive::MAX_XML_SIZE,
    pages,
    xml::{decode, local_name, push_reference, reader},
};
use crate::opening::{OpeningParagraph, Sheet};

/// Chapters looked at: real books have text after a cover and a title page.
const MAX_CHAPTERS: usize = 8;
/// Decompressed bytes read of each one.
const CHAPTER_START: u64 = 256 * 1024;

/// The first bytes of an entry, as many as asked, or `None` if the book has no such entry.
pub type ReadStart<'a> = dyn FnMut(&str, u64) -> Result<Option<Vec<u8>>, FormatError> + 'a;

pub fn read(entry: &mut ReadStart) -> Result<Vec<OpeningParagraph>, FormatError> {
    // One byte more, so that a file above the limit is refused, not cut.
    let package = pages::package_of(&mut |name| entry(name, MAX_XML_SIZE + 1))?;
    for id in package.spine.iter().take(MAX_CHAPTERS) {
        let Some(path) = package.item(id).and_then(|item| item.path.as_deref()) else {
            continue;
        };
        // A damaged chapter does not hide the next one.
        let Ok(Some(start)) = entry(path, CHAPTER_START) else {
            continue;
        };
        let opening = paragraphs(&decode(&start));
        if !opening.is_empty() {
            return Ok(opening);
        }
    }
    Ok(Vec::new())
}

/// The text of `<body>` split where a block starts or ends. It may stop anywhere.
fn paragraphs(xhtml: &str) -> Vec<OpeningParagraph> {
    let mut sheet = Sheet::default();
    let mut text = String::new();
    let (mut open, mut heading, mut hidden) = (false, false, 0_usize);
    let mut reader = reader(xhtml);
    while !sheet.is_full() {
        let event = reader.read_event();
        let name = match &event {
            Ok(Event::Start(element) | Event::Empty(element)) => local_name(element),
            Ok(Event::End(element)) => element.local_name().as_ref().to_owned(),
            _ => String::new(),
        };
        if is_block(&name) {
            sheet.add(heading, &text);
            text.clear();
        }
        match event {
            Ok(Event::Start(_)) => match name.as_str() {
                "body" => open = true,
                "script" | "style" => hidden += 1,
                _ => heading |= is_heading(&name),
            },
            Ok(Event::End(_)) => match name.as_str() {
                "body" => open = false,
                "script" | "style" => hidden = hidden.saturating_sub(1),
                _ => heading &= !is_heading(&name),
            },
            Ok(Event::Text(content)) if open && hidden == 0 => {
                text.push_str(&content.xml10_content());
            }
            Ok(Event::CData(content)) if open && hidden == 0 => text.push_str(&content),
            Ok(Event::GeneralRef(reference)) if open && hidden == 0 => {
                push_reference(&mut text, &reference);
            }
            Ok(Event::Eof) | Err(_) => break,
            Ok(_) => {}
        }
    }
    sheet.add(heading, &text);
    sheet.into_paragraphs()
}

fn is_heading(name: &str) -> bool {
    matches!(name, "h1" | "h2" | "h3" | "h4" | "h5" | "h6")
}

/// What starts on a line of its own.
fn is_block(name: &str) -> bool {
    is_heading(name)
        || matches!(
            name,
            "address"
                | "article"
                | "aside"
                | "blockquote"
                | "body"
                | "br"
                | "center"
                | "dd"
                | "div"
                | "dl"
                | "dt"
                | "figcaption"
                | "figure"
                | "footer"
                | "header"
                | "hr"
                | "li"
                | "main"
                | "nav"
                | "ol"
                | "p"
                | "pre"
                | "section"
                | "table"
                | "td"
                | "th"
                | "tr"
                | "ul"
        )
}
