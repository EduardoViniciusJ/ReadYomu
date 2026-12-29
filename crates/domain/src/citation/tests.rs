use serde_json::{Value, json};

use super::*;

mod reference;

fn input() -> Value {
    json!({
        "authors": [{ "family": "Silva", "given": "Ana Maria" }],
        "title": "Título", "subtitle": "", "edition": null,
        "place": "Recife", "publisher": "Editora", "year": 2020, "firstSheet": null
    })
}

fn book(changed: Value) -> Result<BookCitation, DomainError> {
    let mut all = input();
    for (key, value) in changed.as_object().unwrap() {
        all[key] = value.clone();
    }
    let input: BookCitationInput = serde_json::from_value(all).unwrap();
    BookCitation::try_from(input)
}

fn authors(names: &[&str]) -> Value {
    let all: Vec<_> = names
        .iter()
        .map(|family| json!({ "family": family, "given": "Ana" }))
        .collect();
    json!({ "authors": all })
}

fn pages(first: &str, last: Option<&str>) -> Locator {
    Locator::Pages {
        first: first.into(),
        last: last.map(Into::into),
    }
}

fn chapter(title: &str) -> Locator {
    Locator::Chapter {
        title: title.into(),
    }
}

fn quoted(
    style: CitationStyle,
    language: UiLanguage,
    changed: Value,
    quote: &str,
    locator: &Locator,
) -> Styled {
    let passage = Passage {
        quote,
        locator,
        ebook: false,
    };
    cite(&book(changed).unwrap(), style, language, passage)
        .unwrap()
        .quotation
}

fn abnt(changed: Value, quote: &str, locator: &Locator) -> String {
    quoted(
        CitationStyle::Abnt,
        UiLanguage::PtBr,
        changed,
        quote,
        locator,
    )
    .text
}

fn apa(changed: Value, quote: &str, locator: &Locator) -> String {
    quoted(
        CitationStyle::Apa,
        UiLanguage::PtBr,
        changed,
        quote,
        locator,
    )
    .text
}

#[test]
fn a_short_quote_has_quotation_marks_and_the_period_after_the_call() {
    let at = pages("10", None);
    let expected = "“Uma frase” (Silva, 2020, p. 10).";
    assert_eq!(abnt(json!({}), "Uma frase.", &at), expected);
    assert_eq!(apa(json!({}), "Uma frase.", &at), expected);
    let html = quoted(CitationStyle::Abnt, UiLanguage::PtBr, json!({}), "a", &at).html;
    assert_eq!(html, "<p>“a” (Silva, 2020, p. 10).</p>");
}

#[test]
fn white_space_is_collapsed_and_inner_quotation_marks_become_single() {
    let text = abnt(json!({}), "  diz \"sim\"\n  e “não”?  ", &Locator::None);
    assert_eq!(text, "“diz 'sim' e ‘não’?” (Silva, 2020).");
}

#[test]
fn two_pages_are_a_range() {
    let at = pages("10", Some("11"));
    assert_eq!(abnt(json!({}), "a", &at), "“a” (Silva, 2020, p. 10-11).");
    assert_eq!(apa(json!({}), "a", &at), "“a” (Silva, 2020, pp. 10–11).");
    let same = pages("10", Some("10"));
    assert_eq!(apa(json!({}), "a", &same), "“a” (Silva, 2020, p. 10).");
}

#[test]
fn the_call_names_the_authors_as_each_style_asks() {
    let none = &Locator::None;
    for (names, in_abnt, in_apa) in [
        (&["Silva", "Souza"][..], "Silva; Souza", "Silva & Souza"),
        (
            &["Silva", "Souza", "Lima"],
            "Silva; Souza; Lima",
            "Silva et al.",
        ),
        (
            &["Silva", "Souza", "Lima", "Reis"],
            "Silva et al.",
            "Silva et al.",
        ),
    ] {
        let expected = format!("“a” ({in_abnt}, 2020).");
        assert_eq!(abnt(authors(names), "a", none), expected);
        let expected = format!("“a” ({in_apa}, 2020).");
        assert_eq!(apa(authors(names), "a", none), expected);
    }
}

#[test]
fn a_long_quote_is_a_block_without_quotation_marks() {
    let at = pages("10", None);
    let lines = format!("{}fim.", "a".repeat(260));
    let block = quoted(
        CitationStyle::Abnt,
        UiLanguage::PtBr,
        json!({}),
        &lines,
        &at,
    );
    let body = lines.trim_end_matches('.');
    assert_eq!(block.text, format!("{body} (Silva, 2020, p. 10)."));
    let style = "margin-left:4cm;font-size:10pt";
    assert_eq!(
        block.html,
        format!("<p style=\"{style}\">{}</p>", block.text)
    );

    let words = format!("{}fim.", "um ".repeat(39));
    let block = quoted(CitationStyle::Apa, UiLanguage::PtBr, json!({}), &words, &at);
    assert_eq!(block.text, format!("{words} (Silva, 2020, p. 10)"));
    assert_eq!(
        block.html,
        format!("<p style=\"margin-left:1.27cm\">{}</p>", block.text)
    );
    // One word less is still short.
    let words = "um ".repeat(39);
    assert!(apa(json!({}), &words, &at).starts_with('“'));
}

#[test]
fn a_chapter_with_a_number_is_named_by_it() {
    for title in [
        "Capítulo 3",
        "CAPÍTULO III — O mar",
        "Cap. 3",
        "Chapter 3: Sea",
    ] {
        let number = if title.contains("III") { "III" } else { "3" };
        let expected = format!("“a” (Silva, 2020, cap. {number}).");
        assert_eq!(abnt(json!({}), "a", &chapter(title)), expected, "{title}");
        assert_eq!(apa(json!({}), "a", &chapter(title)), expected, "{title}");
    }
    let english = quoted(
        CitationStyle::Apa,
        UiLanguage::En,
        json!({}),
        "a",
        &chapter("Chapter 3"),
    );
    assert_eq!(english.text, "“a” (Silva, 2020, Chapter 3).");
}

#[test]
fn a_chapter_without_a_number_keeps_its_title() {
    let at = chapter("Os olhos de ressaca");
    let expected = "“a” (Silva, 2020, Os olhos de ressaca).";
    assert_eq!(abnt(json!({}), "a", &at), expected);
    let expected = "“a” (Silva, 2020, seção “Os olhos de ressaca”).";
    assert_eq!(apa(json!({}), "a", &at), expected);
    let english = quoted(CitationStyle::Apa, UiLanguage::En, json!({}), "a", &at);
    assert_eq!(
        english.text,
        "“a” (Silva, 2020, “Os olhos de ressaca” section)."
    );
}

#[test]
fn what_comes_from_the_book_is_escaped_in_the_html() {
    let found = quoted(
        CitationStyle::Apa,
        UiLanguage::PtBr,
        authors(&["<b>", "A&B"]),
        "<script>x</script>",
        &pages("<1>", None),
    );
    assert_eq!(
        found.html,
        "<p>“&lt;script&gt;x&lt;/script&gt;” (&lt;b&gt; &amp; A&amp;B, 2020, p. &lt;1&gt;).</p>"
    );
}

#[test]
fn a_block_keeps_the_quotation_marks_of_the_text() {
    let at = Locator::None;
    let abnt_long = format!("diz \"sim\" e “não” {}", "a".repeat(260));
    let found = abnt(json!({}), &abnt_long, &at);
    assert!(found.starts_with("diz \"sim\" e “não” "), "{found}");
    let apa_long = format!("diz \"sim\" e “não” {}", "um ".repeat(40));
    let found = apa(json!({}), &apa_long, &at);
    assert!(found.starts_with("diz \"sim\" e “não” "), "{found}");
}
