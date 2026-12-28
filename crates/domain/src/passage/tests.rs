use super::*;

fn at(segment: u32, offset: u32) -> Location {
    Location { segment, offset }
}

fn span(segment: u32, start: u32, end: u32) -> TextSpan {
    TextSpan {
        start: at(segment, start),
        end: at(segment, end),
    }
}

fn find(text: &str, until: Option<&str>, segments: &[&str]) -> Vec<TextSpan> {
    let mut search = PassageSearch::new(PassageQuery::parse(text, until).unwrap());
    for (number, segment) in (0..).zip(segments) {
        search.feed(number, segment);
    }
    search.finish()
}

#[test]
fn a_quoted_text_is_found_where_it_is() {
    let book = ["Nothing here.", "It was night. Capitu came in."];
    assert_eq!(find("Capitu came", None, &book), [span(1, 14, 25)]);
    assert_eq!(find("Capitu left", None, &book), []);
}

#[test]
fn every_place_of_a_repeated_text_is_found_in_order() {
    let book = ["the end, the end", "The end"];
    assert_eq!(
        find("the end", None, &book),
        [span(0, 0, 7), span(0, 9, 16), span(1, 0, 7)]
    );
    // One after the other, never one over the other.
    assert_eq!(
        find("a a", None, &["a a a a"]),
        [span(0, 0, 3), span(0, 4, 7)]
    );
}

#[test]
fn white_space_case_accents_and_kind_of_quotes_do_not_count() {
    let book = ["Disse:\n  \u{201C}Voc\u{EA} n\u{E3}o vem\u{201D}\u{A0}ele."];
    for quoted in [
        "\u{201C}Voc\u{EA} n\u{E3}o vem\u{201D}",
        "\"voce nao\nvem\"",
        "  \"VOC\u{CA}  N\u{C3}O VEM\" ",
        // The accent as a character of its own.
        "\"Voce\u{302} na\u{303}o vem\"",
        // Two paragraphs of the page may have no space between them.
        "\"Voc\u{EA}n\u{E3}ovem\"",
    ] {
        assert_eq!(find(quoted, None, &book), [span(0, 9, 23)], "{quoted:?}");
    }
}

#[test]
fn a_place_never_starts_or_ends_in_a_space() {
    let book = ["one.\n\n  two three \n\n four"];
    assert_eq!(find(" two three ", None, &book), [span(0, 8, 17)]);
}

#[test]
fn places_count_utf16_units_and_keep_whole_characters() {
    // An emoji is two units; an accent apart stays with its letter.
    assert_eq!(
        find("caf\u{E9}", None, &["\u{1F600} cafe\u{301}!"]),
        [span(0, 3, 8)]
    );
    assert_eq!(
        find("ok \u{1F600}", None, &["\u{1F600} ok \u{1F600}."]),
        [span(0, 3, 8)]
    );
}

#[test]
fn a_long_passage_goes_from_its_first_words_to_its_last_ones() {
    let book = ["Begin one, middle, finish. Begin two, middle, finish. Other"];
    assert_eq!(
        find("Begin", Some("finish."), &book),
        [span(0, 0, 26), span(0, 27, 53)]
    );
    assert_eq!(find("Begin two", Some("finish."), &book), [span(0, 27, 53)]);
    // The last words come after the first ones.
    assert_eq!(find("Other", Some("finish."), &book), []);
    assert_eq!(find("Begin", Some("nowhere"), &book), []);
}

#[test]
fn the_last_words_may_be_the_end_of_the_first_ones() {
    let book = ["Only a short sentence. Another sentence."];
    let found = find("Only a short sentence.", Some("sentence."), &book);
    assert_eq!(found, [span(0, 0, 22)]);
}

#[test]
fn a_passage_may_go_on_in_the_next_segments() {
    let book = ["A page ends in the mid", "", "dle of a word. End."];
    let whole = TextSpan {
        start: at(0, 12),
        end: at(2, 14),
    };
    assert_eq!(find("in the middle of a word.", None, &book), [whole]);
    assert_eq!(find("in the", Some("a word."), &book), [whole]);
}

#[test]
fn a_text_without_letters_is_nothing_to_look_for() {
    for text in ["", "  \n\u{A0}", "\u{301}"] {
        assert_eq!(
            PassageQuery::parse(text, None).map(drop),
            Err(DomainError::EmptyPassage),
            "{text:?}"
        );
        assert_eq!(
            PassageQuery::parse("words", Some(text)).map(drop),
            Err(DomainError::EmptyPassage),
            "{text:?}"
        );
    }
}

#[test]
fn a_quoted_text_has_a_limit() {
    let most = "\u{E9}".repeat(MAX_PASSAGE_CHARS);
    let over = format!("{most}a");
    assert!(PassageQuery::parse(&most, Some(&most)).is_ok());
    let too_long = Err(DomainError::PassageTooLong);
    assert_eq!(PassageQuery::parse(&over, None).map(drop), too_long);
    assert_eq!(PassageQuery::parse("a", Some(&over)).map(drop), too_long);
}

#[test]
fn the_errors_have_stable_codes() {
    assert_eq!(DomainError::EmptyPassage.code(), "nothing_to_highlight");
    assert_eq!(DomainError::PassageTooLong.code(), "passage_too_long");
}

#[test]
fn two_readings_of_a_pdf_page_have_the_same_letters() {
    for (rust, window) in [
        (
            "cora\u{E7}\u{E3}o de m\u{E3}e",
            "cora-\u{E7}\u{E3}o  de\nm\u{E3}e",
        ),
        ("the first office", "the \u{FB01}rst o\u{FB03}ce"),
        ("cafe\u{301}, 10", "caf\u{E9} 10"),
        ("a \u{2022} b", "a b"),
        ("\u{6F22}\u{5B57}", "\u{6F22} \u{5B57}"),
    ] {
        assert!(same_letters(rust, window), "{rust:?} {window:?}");
    }
}

#[test]
fn other_letters_or_none_are_not_the_same() {
    // Only so that this test says something before there is any code.
    assert!(same_letters("cat", "cat"));
    for (a, b) in [
        ("cat", "cats"),
        ("page 1", "page 2"),
        ("", ""),
        ("...", "!!!"),
        ("", "a"),
    ] {
        assert!(!same_letters(a, b), "{a:?} {b:?}");
    }
}

/// What was found in one segment, as text.
fn found<'a>(text: &str, until: Option<&str>, segment: &'a str) -> Vec<&'a str> {
    let spans = find(text, until, &[segment]);
    let slice = |span: &TextSpan| {
        crate::slice_units(
            segment,
            span.start.offset as usize,
            span.end.offset as usize,
        )
    };
    spans.iter().map(slice).collect()
}

#[test]
fn a_passage_starts_and_ends_with_whole_words() {
    let book = "Ele saiu. Tudo como marcado. Depois viu o mar. Fim.";
    assert_eq!(
        found("Ele saiu", Some("o mar"), book),
        ["Ele saiu. Tudo como marcado. Depois viu o mar"]
    );
    let book = "start article (art) smart";
    assert_eq!(find("art", None, &[book]), [span(0, 15, 18)]);
    assert_eq!(find("10", None, &["100 210 10%"]), [span(0, 8, 10)]);
    // Not even when the word goes on after an accent of its own.
    assert_eq!(found("na\u{303}", None, "na\u{303}o"), [""; 0]);
}

#[test]
fn a_word_may_touch_what_is_not_part_of_it() {
    // A heading and its paragraph may have no space between them.
    let book = "Chapter OneIt was night.";
    assert_eq!(found("It was night.", None, book), ["It was night."]);
    assert_eq!(found("Chapter One", None, book), ["Chapter One"]);
    assert_eq!(found("It was", None, "CHAPTER ONEIt was"), ["It was"]);
    // The number of a footnote.
    assert_eq!(found("the word", None, "the word12 and"), ["the word"]);
    // No spaces between words in these scripts.
    let book = "\u{543E}\u{8F29}\u{306F}\u{732B}\u{3067}\u{3042}\u{308B}";
    assert_eq!(found("\u{732B}", None, book), ["\u{732B}"]);
}

#[test]
fn every_beginning_before_the_last_words_is_a_place() {
    let book = "The man sat. He slept. The man stood and left the room. End.";
    assert_eq!(
        found("The man", Some("left the room."), book),
        [
            "The man sat. He slept. The man stood and left the room.",
            "The man stood and left the room."
        ]
    );
}

#[test]
fn invisible_characters_and_ligatures_do_not_hide_a_text() {
    let page = "a co\u{AD}ra\u{200B}\u{E7}\u{E3}o \u{FB01}nal o\u{FB03}ce";
    assert_eq!(
        found("cora\u{E7}\u{E3}o final", None, page),
        ["co\u{AD}ra\u{200B}\u{E7}\u{E3}o \u{FB01}nal"]
    );
    // The same the other way around.
    assert_eq!(found("of\u{AD}\u{FB01}ce", None, "the office"), ["office"]);
    // They are not the end of a word, and a ligature is never cut.
    assert_eq!(found("co", None, "co\u{AD}ra"), [""; 0]);
    assert_eq!(found("of", None, "o\u{FB03}ce"), [""; 0]);
    let nothing = PassageQuery::parse("\u{AD}\u{200B}\u{FEFF}", None);
    assert_eq!(nothing.map(drop), Err(DomainError::EmptyPassage));
}
