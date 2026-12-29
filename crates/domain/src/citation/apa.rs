//! APA, 7th edition.

use super::{
    BookCitation, Locator,
    text::{self, Part, Styled, paragraph},
};
use crate::UiLanguage;

/// From this many words on, a quote is a block.
const BLOCK_WORDS: usize = 40;
const BLOCK_CSS: &str = "margin-left:1.27cm";

pub(super) fn quotation(
    book: &BookCitation,
    quote: &str,
    locator: &Locator,
    language: UiLanguage,
) -> Styled {
    let mut parts = vec![surnames(book), year(book, language)];
    parts.extend(place_in_book(locator, language));
    let call = format!("({})", parts.join(", "));
    if quote.split(' ').count() >= BLOCK_WORDS {
        let block = format!("{quote} {call}");
        return paragraph(Some(BLOCK_CSS), &[Part::Plain(block)]);
    }
    let body = text::without_period(quote);
    let body = text::single_marks(body);
    paragraph(None, &[Part::Plain(format!("“{body}” {call}."))])
}

fn surnames(book: &BookCitation) -> String {
    match book.authors.as_slice() {
        [only] => only.family.clone(),
        [first, second] => format!("{} & {}", first.family, second.family),
        [first, ..] => format!("{} et al.", first.family),
        [] => String::new(),
    }
}

fn year(book: &BookCitation, language: UiLanguage) -> String {
    let unknown = match language {
        UiLanguage::PtBr => "s.d.",
        UiLanguage::En => "n.d.",
    };
    book.year
        .map_or_else(|| unknown.into(), |year| year.to_string())
}

fn place_in_book(locator: &Locator, language: UiLanguage) -> Option<String> {
    match locator {
        Locator::None => None,
        Locator::Pages { first, last } => Some(match last {
            Some(last) if last != first => format!("pp. {first}–{last}"),
            _ => format!("p. {first}"),
        }),
        Locator::Chapter { title } => Some(chapter(title, language)),
    }
}

fn chapter(title: &str, language: UiLanguage) -> String {
    match (text::chapter_number(title), language) {
        (Some(number), UiLanguage::PtBr) => format!("cap. {number}"),
        (Some(number), UiLanguage::En) => format!("Chapter {number}"),
        (None, UiLanguage::PtBr) => format!("seção “{title}”"),
        (None, UiLanguage::En) => format!("“{title}” section"),
    }
}

pub(super) fn reference(book: &BookCitation, language: UiLanguage) -> Styled {
    let mut title = book.title.clone();
    if !book.subtitle.is_empty() {
        title += &format!(": {}", book.subtitle);
    }
    let edition = book.edition.filter(|edition| *edition > 1);
    let mut after = edition.map_or_else(String::new, |number| {
        format!(" ({} ed.)", ordinal(number, language))
    });
    if edition.is_some() || !title.ends_with(['.', '?', '!']) {
        after.push('.');
    }
    if !book.publisher.is_empty() {
        after += &format!(" {}", text::sentence(&book.publisher));
    }
    let head = format!(
        "{} ({}). ",
        text::sentence(&authors(book)),
        year(book, language)
    );
    paragraph(
        None,
        &[Part::Plain(head), Part::Italic(title), Part::Plain(after)],
    )
}

fn authors(book: &BookCitation) -> String {
    let mut names: Vec<_> = book
        .authors
        .iter()
        .map(|author| match initials(&author.given) {
            given if given.is_empty() => author.family.clone(),
            given => format!("{}, {given}", author.family),
        })
        .collect();
    let last = names.pop().unwrap_or_default();
    if names.is_empty() {
        return last;
    }
    format!("{}, & {last}", names.join(", "))
}

/// "Ana Maria" is "A. M.", "J.R.R." is "J. R. R." and "Jean-Paul" is "J.-P."; "de" and "da"
/// stay as they are.
fn initials(given: &str) -> String {
    let initial = |part: &str| {
        let first = part.chars().next()?;
        let particle = first.is_lowercase();
        Some(if particle {
            part.to_owned()
        } else {
            format!("{first}.")
        })
    };
    // Initials written together are one word each.
    let written = |part: &str| {
        let each: Vec<_> = part.split('.').filter_map(initial).collect();
        (!each.is_empty()).then(|| each.join(" "))
    };
    let name = |name: &str| {
        let parts: Vec<_> = name.split('-').filter_map(written).collect();
        parts.join("-")
    };
    given.split(' ').map(name).collect::<Vec<_>>().join(" ")
}

fn ordinal(number: u16, language: UiLanguage) -> String {
    if language == UiLanguage::PtBr {
        return format!("{number}.");
    }
    let suffix = match (number % 10, number % 100) {
        (_, 11..=13) => "th",
        (1, _) => "st",
        (2, _) => "nd",
        (3, _) => "rd",
        _ => "th",
    };
    format!("{number}{suffix}")
}
