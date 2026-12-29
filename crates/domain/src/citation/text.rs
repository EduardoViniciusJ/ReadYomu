//! The pieces both styles are written with.

use serde::Serialize;

use crate::is_space;

/// The same text for a rich editor and for a plain one.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Styled {
    pub html: String,
    pub text: String,
}

/// A piece of a paragraph and how it looks.
pub(super) enum Part {
    Plain(String),
    Bold(String),
    Italic(String),
}

/// One paragraph. Everything in it is escaped: it comes from the book or from the user.
pub(super) fn paragraph(css: Option<&str>, parts: &[Part]) -> Styled {
    let open = css.map_or_else(|| "<p>".into(), |css| format!("<p style=\"{css}\">"));
    let mut styled = Styled {
        html: open,
        text: String::new(),
    };
    for part in parts {
        let (tag, words) = match part {
            Part::Plain(words) => (None, words),
            Part::Bold(words) => (Some("b"), words),
            Part::Italic(words) => (Some("i"), words),
        };
        styled.text.push_str(words);
        match tag {
            Some(tag) => styled.html += &format!("<{tag}>{}</{tag}>", escape(words)),
            None => styled.html += &escape(words),
        }
    }
    styled.html.push_str("</p>");
    styled
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Every run of white space as one space, none at the ends.
pub(super) fn one_line(text: &str) -> String {
    let words: Vec<_> = text
        .split(is_space)
        .filter(|word| !word.is_empty())
        .collect();
    words.join(" ")
}

/// Its own quotation marks made single, for a passage that goes between double ones.
pub(super) fn single_marks(quote: &str) -> String {
    quote
        .chars()
        .map(|c| match c {
            '“' => '‘',
            '”' => '’',
            '"' => '\'',
            other => other,
        })
        .collect()
}

/// Without the period at the end, which moves after the call. An ellipsis stays.
pub(super) fn without_period(quote: &str) -> &str {
    match quote.strip_suffix('.') {
        Some(rest) if !rest.ends_with('.') => rest,
        _ => quote,
    }
}

/// With a period, unless it already ends a sentence.
pub(super) fn sentence(text: &str) -> String {
    if text.ends_with(['.', '?', '!']) {
        text.to_owned()
    } else {
        format!("{text}.")
    }
}

/// "3" or "III", when the title of the chapter says its number.
pub(super) fn chapter_number(title: &str) -> Option<&str> {
    let mut words = title.split_whitespace();
    let first = words.next()?.to_lowercase();
    if !["capítulo", "capitulo", "chapter", "cap."].contains(&first.as_str()) {
        return None;
    }
    let number = words
        .next()?
        .trim_end_matches(|c: char| !c.is_alphanumeric());
    let arabic = number.chars().all(|c| c.is_ascii_digit());
    let roman = number.chars().all(|c| "IVXLCDM".contains(c));
    (!number.is_empty() && (arabic || roman)).then_some(number)
}
