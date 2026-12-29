//! What a citation of a passage of a book starts from.

use readyomu_domain::{
    Author, BookCitation, BookCitationInput, BookFormat, Citation, CitationStyle, Location,
    Locator, MAX_CITATION_FIELD_UNITS, MAX_PAGE_LABEL_UNITS, Passage, UiLanguage, cite,
};
use serde::{Deserialize, Serialize};

mod chapter;

use crate::library::find;
use crate::places::Places;
use crate::store::{Book, Store, StoreError};

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// A place in the text: a chapter (or a sheet of a PDF) and the characters before it.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Point {
    pub segment: u32,
    pub offset: u32,
}

/// The pages a PDF itself prints on the sheets of the passage.
#[derive(Debug, Clone, Deserialize)]
pub struct PrintedPages {
    pub first: String,
    pub last: String,
}

#[derive(Debug, Default, Serialize)]
pub struct Draft {
    pub citation: BookCitation,
    /// The user filled it before; if not, it is what the file says.
    pub saved: bool,
    pub locator: Locator,
    /// The pages are sheets of the file: the PDF does not say what is printed on them.
    pub sheet: bool,
}

pub fn draft(
    store: &Store,
    book_id: &str,
    from: Point,
    to: Option<Point>,
    printed: Option<PrintedPages>,
) -> Result<Draft> {
    let book = find(store, book_id)?;
    let saved = store.library.citation(&book.id).map_err(code)?;
    let first_sheet = saved.as_ref().and_then(BookCitation::first_sheet);
    let to = to.unwrap_or(from);
    let last = last_character(from, to);
    let (locator, sheet) = match book.format {
        BookFormat::Pdf => pdf_locator(from.segment, last.segment, first_sheet, printed),
        _ => (text_locator(store, &book, from, to)?, false),
    };
    Ok(Draft {
        saved: saved.is_some(),
        citation: saved.map_or_else(|| suggestion(store, &book), Ok)?,
        locator,
        sheet,
    })
}

pub fn save(store: &Store, book_id: &str, input: BookCitationInput) -> Result<()> {
    let book = find(store, book_id)?;
    let data = BookCitation::try_from(input).map_err(|error| error.code())?;
    store.library.save_citation(&book.id, &data).map_err(code)
}

pub fn format(
    store: &Store,
    book_id: &str,
    input: BookCitationInput,
    style: CitationStyle,
    language: UiLanguage,
    quote: &str,
    locator: &Locator,
) -> Result<Citation> {
    let book = find(store, book_id)?;
    let data = BookCitation::try_from(input).map_err(|error| error.code())?;
    let passage = Passage {
        quote,
        locator,
        ebook: book.format == BookFormat::Epub,
    };
    cite(&data, style, language, passage).map_err(|error| error.code())
}

fn code(error: StoreError) -> &'static str {
    error.code()
}

/// What the file says, and nothing else.
fn suggestion(store: &Store, book: &Book) -> Result<BookCitation> {
    let imprint = store.pages.imprint(book);
    // The full name is not turned around: the user puts the surname in its place.
    let author = book.author.as_deref().map(|name| Author {
        family: String::new(),
        given: usable(name),
    });
    let input = BookCitationInput {
        authors: author.into_iter().collect(),
        title: usable(&book.title),
        publisher: imprint.publisher.unwrap_or_default(),
        year: imprint.year.map(i64::from),
        ..BookCitationInput::default()
    };
    BookCitation::try_from(input).map_err(|error| error.code())
}

/// A text of the file that a field can hold; a longer one is left out.
fn usable(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let fits = line.encode_utf16().count() <= MAX_CITATION_FIELD_UNITS;
    if fits && !line.chars().any(char::is_control) {
        line
    } else {
        String::new()
    }
}

/// The page the publisher printed or else the chapter. Never the estimated page.
fn text_locator(store: &Store, book: &Book, from: Point, to: Point) -> Result<Locator> {
    let places = Places::of(store, book).map_err(code)?;
    let at = |point: Point| {
        places.at(Location {
            segment: point.segment,
            offset: point.offset,
        })
    };
    let start = at(from);
    if let Some(first) = start.publisher_page.filter(|page| is_label(page)) {
        let last = at(last_character(from, to))
            .publisher_page
            .filter(|page| is_label(page));
        return Ok(pages(first, last));
    }
    let chapter = chapter::at(store, book, from)?.map(|title| usable(&title));
    Ok(match chapter.filter(|title| !title.is_empty()) {
        Some(title) => Locator::Chapter { title },
        None => Locator::None,
    })
}

/// What the user corrected wins, then what the file prints, then the sheet itself.
fn pdf_locator(
    from: u32,
    to: u32,
    first_sheet: Option<u32>,
    printed: Option<PrintedPages>,
) -> (Locator, bool) {
    let [from, to] = [from, to].map(|segment| segment.saturating_add(1));
    let printed = printed.filter(|pages| is_label(&pages.first) && is_label(&pages.last));
    let numbered = |first: u32| {
        let number = |sheet: u32| sheet.checked_sub(first).map(|past| (past + 1).to_string());
        number(from).map(|start| pages(start, number(to)))
    };
    if let Some(locator) = first_sheet.and_then(numbered) {
        return (locator, false);
    }
    match (printed, first_sheet) {
        (Some(labels), _) => (pages(labels.first, Some(labels.last)), false),
        (None, None) => (pages(from.to_string(), Some(to.to_string())), true),
        (None, Some(_)) => (Locator::None, false),
    }
}

/// The end of a selection is after its last character: that character names the last page,
/// and it is never before where the selection starts.
fn last_character(from: Point, to: Point) -> Point {
    let last = match (to.offset.checked_sub(1), to.segment.checked_sub(1)) {
        (Some(offset), _) => Point { offset, ..to },
        (None, Some(segment)) => Point {
            segment,
            offset: u32::MAX,
        },
        (None, None) => to,
    };
    if (last.segment, last.offset) < (from.segment, from.offset) {
        from
    } else {
        last
    }
}

fn is_label(page: &str) -> bool {
    !page.trim().is_empty() && page.encode_utf16().count() <= MAX_PAGE_LABEL_UNITS
}

fn pages(first: String, last: Option<String>) -> Locator {
    let last = last.filter(|last| *last != first);
    Locator::Pages { first, last }
}
