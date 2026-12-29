use serde_json::{Value, json};

use super::*;
use crate::MAX_QUOTE_UNITS;

fn reference(style: CitationStyle, language: UiLanguage, changed: Value, ebook: bool) -> Styled {
    let passage = Passage {
        quote: "a",
        locator: &Locator::None,
        ebook,
    };
    cite(&book(changed).unwrap(), style, language, passage)
        .unwrap()
        .reference
}

fn abnt_of(changed: Value) -> String {
    reference(CitationStyle::Abnt, UiLanguage::PtBr, changed, false).text
}

fn apa_of(changed: Value) -> String {
    reference(CitationStyle::Apa, UiLanguage::PtBr, changed, false).text
}

#[test]
fn a_full_reference_marks_the_title() {
    let full = json!({ "subtitle": "um estudo", "edition": 2 });
    let abnt = reference(CitationStyle::Abnt, UiLanguage::PtBr, full.clone(), false);
    assert_eq!(
        abnt.text,
        "SILVA, Ana Maria. Título: um estudo. 2. ed. Recife: Editora, 2020."
    );
    assert_eq!(
        abnt.html,
        "<p>SILVA, Ana Maria. <b>Título</b>: um estudo. 2. ed. Recife: Editora, 2020.</p>"
    );
    let apa = reference(CitationStyle::Apa, UiLanguage::PtBr, full, false);
    assert_eq!(
        apa.text,
        "Silva, A. M. (2020). Título: um estudo (2. ed.). Editora."
    );
    assert_eq!(
        apa.html,
        "<p>Silva, A. M. (2020). <i>Título: um estudo</i> (2. ed.). Editora.</p>"
    );
}

#[test]
fn several_authors_are_listed() {
    let three = authors(&["Silva", "Souza", "Lima", "Reis"]);
    assert!(abnt_of(three).starts_with("SILVA, Ana; SOUZA, Ana; LIMA, Ana; REIS, Ana. Título."),);
    let two = authors(&["Silva", "Souza"]);
    assert!(apa_of(two).starts_with("Silva, A., & Souza, A. (2020)."));
    let three = authors(&["Silva", "Souza", "Lima"]);
    assert!(apa_of(three).starts_with("Silva, A., Souza, A., & Lima, A. (2020)."));
}

#[test]
fn a_name_in_one_piece_and_a_title_that_ends_the_sentence() {
    let changed = json!({
        "authors": [{ "family": "IBGE", "given": "" }],
        "title": "Quem somos?"
    });
    assert_eq!(
        abnt_of(changed.clone()),
        "IBGE. Quem somos? Recife: Editora, 2020."
    );
    assert_eq!(apa_of(changed), "IBGE. (2020). Quem somos? Editora.");
    let hyphen = json!({ "authors": [{ "family": "Sartre", "given": "Jean-Paul" }] });
    assert!(apa_of(hyphen).starts_with("Sartre, J.-P. (2020)."));
    // A particle is not a name: it is not turned into an initial.
    let particle = json!({ "authors": [{ "family": "Assis", "given": "Machado de" }] });
    assert!(apa_of(particle).starts_with("Assis, M. de. (2020)."));
}

#[test]
fn each_letter_of_names_written_together_is_an_initial() {
    for (given, initials) in [
        ("J.R.R.", "J. R. R."),
        ("J. R. R.", "J. R. R."),
        ("J.-P.", "J.-P."),
    ] {
        let changed = json!({ "authors": [{ "family": "Tolkien", "given": given }] });
        let found = apa_of(changed);
        let expected = format!("Tolkien, {initials} (2020).");
        assert!(found.starts_with(&expected), "{given}: {found}");
    }
}

#[test]
fn what_is_missing_is_said_to_be_missing_and_never_made_up() {
    for (changed, expected) in [
        (json!({ "place": "" }), "[S. l.]: Editora, 2020."),
        (json!({ "publisher": "" }), "Recife: [s. n.], 2020."),
        (
            json!({ "place": "", "publisher": " " }),
            "[S. l.: s. n.], 2020.",
        ),
    ] {
        let found = abnt_of(changed);
        assert_eq!(found, format!("SILVA, Ana Maria. Título. {expected}"));
    }
    assert_eq!(
        apa_of(json!({ "publisher": "" })),
        "Silva, A. M. (2020). Título."
    );
}

#[test]
fn apa_accepts_a_book_without_a_year_and_abnt_does_not() {
    let without = json!({ "year": null });
    assert_eq!(
        apa_of(without.clone()),
        "Silva, A. M. (s.d.). Título. Editora."
    );
    let english = reference(CitationStyle::Apa, UiLanguage::En, without.clone(), false);
    assert_eq!(english.text, "Silva, A. M. (n.d.). Título. Editora.");
    assert_refused(CitationStyle::Abnt, without);
}

#[test]
fn the_edition_follows_the_language_and_the_first_one_is_not_said() {
    for (edition, said) in [
        (2, "2nd"),
        (3, "3rd"),
        (4, "4th"),
        (11, "11th"),
        (21, "21st"),
    ] {
        let changed = json!({ "edition": edition });
        let found = reference(CitationStyle::Apa, UiLanguage::En, changed, false).text;
        assert!(found.contains(&format!("({said} ed.)")), "{found}");
    }
    assert!(!apa_of(json!({ "edition": 1 })).contains("ed."));
    assert!(!abnt_of(json!({ "edition": 1 })).contains("ed."));
}

#[test]
fn only_abnt_says_that_it_is_an_ebook() {
    let abnt = reference(CitationStyle::Abnt, UiLanguage::PtBr, json!({}), true);
    assert!(abnt.text.ends_with("2020. E-book."), "{}", abnt.text);
    let apa = reference(CitationStyle::Apa, UiLanguage::PtBr, json!({}), true);
    assert!(apa.text.ends_with("Editora."), "{}", apa.text);
}

fn assert_refused(style: CitationStyle, changed: Value) {
    let passage = Passage {
        quote: "a",
        locator: &Locator::None,
        ebook: false,
    };
    let book = book(changed.clone()).unwrap();
    let found = cite(&book, style, UiLanguage::PtBr, passage);
    assert_eq!(found, Err(DomainError::IncompleteCitation), "{changed}");
}

#[test]
fn a_citation_needs_an_author_and_a_title() {
    for style in [CitationStyle::Abnt, CitationStyle::Apa] {
        assert_refused(style, json!({ "authors": [] }));
        assert_refused(
            style,
            json!({ "authors": [{ "family": " ", "given": "Ana" }] }),
        );
        assert_refused(style, json!({ "title": "" }));
    }
}

#[test]
fn fields_out_of_the_limits_are_refused() {
    let long = "a".repeat(MAX_CITATION_FIELD_UNITS + 1);
    let many = authors(&["a"; MAX_CITATION_AUTHORS + 1]);
    for changed in [
        json!({ "title": long }),
        json!({ "subtitle": long }),
        json!({ "place": long }),
        json!({ "publisher": long }),
        json!({ "authors": [{ "family": long, "given": "" }] }),
        json!({ "title": "a\u{0}b" }),
        json!({ "year": 999 }),
        json!({ "year": 3000 }),
        json!({ "edition": 0 }),
        json!({ "edition": 1000 }),
        json!({ "firstSheet": 0 }),
        json!({ "firstSheet": 100_001 }),
        many,
    ] {
        assert_eq!(
            book(changed.clone()),
            Err(DomainError::InvalidCitation),
            "{changed}"
        );
    }
}

#[test]
fn a_quote_or_a_page_out_of_the_limits_is_refused() {
    let long = "a".repeat(MAX_QUOTE_UNITS + 1);
    let label = "1".repeat(MAX_PAGE_LABEL_UNITS + 1);
    let none = Locator::None;
    let at = pages(&label, None);
    let title = chapter(&"a".repeat(MAX_CITATION_FIELD_UNITS + 1));
    for (quote, locator) in [
        ("  ", &none),
        (long.as_str(), &none),
        ("a", &at),
        ("a", &title),
    ] {
        let passage = Passage {
            quote,
            locator,
            ebook: false,
        };
        let book = book(json!({})).unwrap();
        let found = cite(&book, CitationStyle::Apa, UiLanguage::En, passage);
        assert_eq!(found, Err(DomainError::InvalidCitation));
    }
}
