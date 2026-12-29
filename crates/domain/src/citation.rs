//! A quote of a book with its reference, in the two styles of academic work.
//! Only what the file or the user gave goes in it: nothing is made up.

use serde::{Deserialize, Serialize};

use crate::{DomainError, MAX_QUOTE_UNITS, UiLanguage, is_space};

mod abnt;
mod apa;
mod text;

pub use text::Styled;

/// Longest title, subtitle, name, place, publisher or chapter.
pub const MAX_CITATION_FIELD_UNITS: usize = 500;
pub const MAX_CITATION_AUTHORS: usize = 20;
/// Longest page as it is printed ("49", "xiv").
pub const MAX_PAGE_LABEL_UNITS: usize = 20;
const YEARS: (i64, i64) = (1000, 2999);
const MAX_EDITION: i64 = 999;
const MAX_SHEET: i64 = 100_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CitationStyle {
    Abnt,
    Apa,
}

/// Surname and the other names apart: turning a full name around by itself goes wrong.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Author {
    pub family: String,
    pub given: String,
}

/// What arrives from outside, before the limits are checked. Empty is not known.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BookCitationInput {
    pub authors: Vec<Author>,
    pub title: String,
    pub subtitle: String,
    pub edition: Option<i64>,
    pub place: String,
    pub publisher: String,
    pub year: Option<i64>,
    pub first_sheet: Option<i64>,
}

/// What a reference needs of a book. The only ways in are `default` and `try_from`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", try_from = "BookCitationInput")]
pub struct BookCitation {
    authors: Vec<Author>,
    title: String,
    subtitle: String,
    edition: Option<u16>,
    place: String,
    publisher: String,
    year: Option<u16>,
    /// PDF only: the sheet of the file that is page 1 of the book.
    first_sheet: Option<u32>,
}

impl BookCitation {
    pub const fn first_sheet(&self) -> Option<u32> {
        self.first_sheet
    }

    /// An author with a surname and a title: less than that is not a reference.
    fn check_complete(&self) -> Result<(), DomainError> {
        let named = self.authors.iter().all(|author| !author.family.is_empty());
        if self.authors.is_empty() || !named || self.title.is_empty() {
            return Err(DomainError::IncompleteCitation);
        }
        Ok(())
    }
}

/// Where the passage is, as the book itself names it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Locator {
    #[default]
    None,
    Pages {
        first: String,
        last: Option<String>,
    },
    Chapter {
        title: String,
    },
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Citation {
    pub quotation: Styled,
    pub reference: Styled,
}

#[derive(Debug, Clone, Copy)]
pub struct Passage<'a> {
    pub quote: &'a str,
    pub locator: &'a Locator,
    /// The book is an EPUB.
    pub ebook: bool,
}

impl TryFrom<BookCitationInput> for BookCitation {
    type Error = DomainError;

    fn try_from(input: BookCitationInput) -> Result<Self, DomainError> {
        Ok(Self {
            authors: authors(&input.authors)?,
            title: field(&input.title)?,
            subtitle: field(&input.subtitle)?,
            edition: within(input.edition, 1, MAX_EDITION)?,
            place: field(&input.place)?,
            publisher: field(&input.publisher)?,
            year: within(input.year, YEARS.0, YEARS.1)?,
            first_sheet: within(input.first_sheet, 1, MAX_SHEET)?,
        })
    }
}

fn authors(input: &[Author]) -> Result<Vec<Author>, DomainError> {
    if input.len() > MAX_CITATION_AUTHORS {
        return Err(DomainError::InvalidCitation);
    }
    let mut authors = Vec::with_capacity(input.len());
    for author in input {
        let family = field(&author.family)?;
        let given = field(&author.given)?;
        if !family.is_empty() || !given.is_empty() {
            authors.push(Author { family, given });
        }
    }
    Ok(authors)
}

/// One line of at most `MAX_CITATION_FIELD_UNITS`, without characters nobody sees.
fn field(value: &str) -> Result<String, DomainError> {
    let line = text::one_line(value);
    let fits = line.encode_utf16().count() <= MAX_CITATION_FIELD_UNITS;
    if !fits || line.chars().any(char::is_control) {
        return Err(DomainError::InvalidCitation);
    }
    Ok(line)
}

fn within<T>(value: Option<i64>, least: i64, most: i64) -> Result<Option<T>, DomainError>
where
    T: TryFrom<i64>,
{
    let Some(value) = value else {
        return Ok(None);
    };
    let fits = (least..=most).contains(&value);
    let number = fits.then(|| T::try_from(value).ok()).flatten();
    number.map(Some).ok_or(DomainError::InvalidCitation)
}

fn check_passage(passage: Passage<'_>) -> Result<(), DomainError> {
    let quote = passage.quote;
    let blank = quote.chars().all(is_space);
    let label = |page: &str| page.encode_utf16().count() <= MAX_PAGE_LABEL_UNITS;
    let placed = match passage.locator {
        Locator::None => true,
        Locator::Pages { first, last } => label(first) && last.as_deref().is_none_or(label),
        Locator::Chapter { title } => field(title).is_ok(),
    };
    if blank || quote.encode_utf16().count() > MAX_QUOTE_UNITS || !placed {
        return Err(DomainError::InvalidCitation);
    }
    Ok(())
}

/// The quote with its call, and the reference of the book.
pub fn cite(
    book: &BookCitation,
    style: CitationStyle,
    language: UiLanguage,
    passage: Passage<'_>,
) -> Result<Citation, DomainError> {
    check_passage(passage)?;
    book.check_complete()?;
    let quote = text::one_line(passage.quote);
    Ok(match style {
        CitationStyle::Abnt => Citation {
            quotation: abnt::quotation(book, &quote, passage.locator),
            reference: abnt::reference(book, passage.ebook)?,
        },
        CitationStyle::Apa => Citation {
            quotation: apa::quotation(book, &quote, passage.locator, language),
            reference: apa::reference(book, language),
        },
    })
}

#[cfg(test)]
mod tests;
