//! ABNT NBR 10520 (the quote and its call) and 6023 (the reference).

use super::{
    BookCitation, Locator,
    text::{self, Part, Styled, paragraph},
};
use crate::DomainError;

/// Past three lines of a page a quote is a block; about this many characters.
const SHORT_QUOTE_CHARS: usize = 250;
const BLOCK_CSS: &str = "margin-left:4cm;font-size:10pt";

pub(super) fn quotation(book: &BookCitation, quote: &str, locator: &Locator) -> Styled {
    let call = call(book, locator);
    let body = text::without_period(quote);
    if quote.chars().count() > SHORT_QUOTE_CHARS {
        let block = format!("{body} {call}.");
        return paragraph(Some(BLOCK_CSS), &[Part::Plain(block)]);
    }
    let body = text::single_marks(body);
    paragraph(None, &[Part::Plain(format!("“{body}” {call}."))])
}

fn call(book: &BookCitation, locator: &Locator) -> String {
    let mut parts = vec![surnames(book), year(book)];
    parts.extend(place_in_book(locator));
    format!("({})", parts.join(", "))
}

fn surnames(book: &BookCitation) -> String {
    let names: Vec<_> = book.authors.iter().map(|one| one.family.as_str()).collect();
    match names.as_slice() {
        [first, _, _, _, ..] => format!("{first} et al."),
        few => few.join("; "),
    }
}

fn year(book: &BookCitation) -> String {
    book.year.map(|year| year.to_string()).unwrap_or_default()
}

fn place_in_book(locator: &Locator) -> Option<String> {
    match locator {
        Locator::None => None,
        Locator::Pages { first, last } => Some(match last {
            Some(last) if last != first => format!("p. {first}-{last}"),
            _ => format!("p. {first}"),
        }),
        Locator::Chapter { title } => Some(match text::chapter_number(title) {
            Some(number) => format!("cap. {number}"),
            None => title.clone(),
        }),
    }
}

pub(super) fn reference(book: &BookCitation, ebook: bool) -> Result<Styled, DomainError> {
    // Without a year the reference would need one made up.
    let year = book.year.ok_or(DomainError::IncompleteCitation)?;
    let mut rest = match book.subtitle.as_str() {
        "" => String::new(),
        subtitle => format!(": {subtitle}"),
    };
    let title_end = if rest.is_empty() { &book.title } else { &rest };
    if !title_end.ends_with(['.', '?', '!']) {
        rest.push('.');
    }
    if let Some(edition) = book.edition.filter(|edition| *edition > 1) {
        rest += &format!(" {edition}. ed.");
    }
    rest += &format!(" {}, {year}.", imprint(book));
    if ebook {
        rest.push_str(" E-book.");
    }
    let parts = [
        Part::Plain(format!("{} ", text::sentence(&authors(book)))),
        Part::Bold(book.title.clone()),
        Part::Plain(rest),
    ];
    Ok(paragraph(None, &parts))
}

fn authors(book: &BookCitation) -> String {
    let names = book.authors.iter().map(|author| {
        let family = author.family.to_uppercase();
        match author.given.as_str() {
            "" => family,
            given => format!("{family}, {given}"),
        }
    });
    names.collect::<Vec<_>>().join("; ")
}

/// Place and publisher, saying which one is not known.
fn imprint(book: &BookCitation) -> String {
    match (book.place.as_str(), book.publisher.as_str()) {
        ("", "") => "[S. l.: s. n.]".into(),
        ("", publisher) => format!("[S. l.]: {publisher}"),
        (place, "") => format!("{place}: [s. n.]"),
        (place, publisher) => format!("{place}: {publisher}"),
    }
}
