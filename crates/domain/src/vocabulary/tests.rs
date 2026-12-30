use super::*;

fn refused(word: &str) -> &'static str {
    check_word(word).expect_err(word).code()
}

#[test]
fn a_word_loses_the_punctuation_and_blanks_around_it() {
    for (given, kept) in [
        ("casa", "casa"),
        ("  “Casa,” ", "Casa"),
        ("(go).", "go"),
        ("¿Qué?", "Qué"),
        ("don't", "don't"),
        ("well-being", "well-being"),
        ("C++", "C++"),
        // An accent typed apart from its letter is part of the word.
        ("cafe\u{301}", "cafe\u{301}"),
        ("ice\r\n  cream", "ice cream"),
    ] {
        assert_eq!(check_word(given).as_deref(), Ok(kept), "{given:?}");
    }
}

#[test]
fn characters_that_do_not_show_are_left_out() {
    let word = check_word("won\u{ad}der\u{200b}ful\u{202e}\0");
    assert_eq!(word.as_deref(), Ok("wonderful"));
}

#[test]
fn what_is_not_a_word_is_refused() {
    for word in ["", "   ", "...", "“”", "1984", "\u{200b}"] {
        assert_eq!(refused(word), "invalid_word", "{word:?}");
    }
}

#[test]
fn a_long_passage_is_not_a_word() {
    let full = "a".repeat(MAX_WORD_UNITS);
    assert_eq!(check_word(&full), Ok(full.clone()));
    assert_eq!(refused(&format!("{full}a")), "word_too_long");
}

#[test]
fn capitals_do_not_make_another_word() {
    assert_eq!(word_key("Casa"), "casa");
    assert_eq!(word_key("ÉTÉ"), word_key("été"));
}

#[test]
fn a_sentence_is_one_line_and_may_be_empty() {
    let sentence = check_sentence("  The cat\n sat\u{ad} down.\t");
    assert_eq!(sentence.as_deref(), Ok("The cat sat down."));
    assert_eq!(check_sentence(" \n ").as_deref(), Ok(""));
    let long = "a ".repeat(MAX_SENTENCE_UNITS);
    assert_eq!(
        check_sentence(&long).map_err(DomainError::code),
        Err("word_sentence_too_long")
    );
}

#[test]
fn a_translation_is_one_line_and_may_be_empty() {
    let translation = check_translation(" casa,\n lar ");
    assert_eq!(translation.as_deref(), Ok("casa, lar"));
    assert_eq!(check_translation("").as_deref(), Ok(""));
    // An emoji counts as two, as the window counts it.
    let long = "😀".repeat(MAX_TRANSLATION_UNITS / 2 + 1);
    assert_eq!(
        check_translation(&long).map_err(DomainError::code),
        Err("word_translation_too_long")
    );
}
