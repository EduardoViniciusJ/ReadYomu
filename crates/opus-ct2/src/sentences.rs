//! Splits text into sentences.

/// Splits after a sentence mark followed by a space: "Hi! Ok." becomes "Hi!" and
/// "Ok.". A mark without a space after it, as in "2.5", does not end a sentence.
pub fn split(text: &str) -> Vec<&str> {
    let mut sentences = Vec::new();
    let mut start = 0;
    let mut chars = text.char_indices().peekable();
    while let Some((_, mark)) = chars.next() {
        let Some(&(end, next)) = chars.peek() else {
            break;
        };
        if matches!(mark, '.' | '!' | '?' | '…') && next.is_whitespace() {
            sentences.push(&text[start..end]);
            start = end;
        }
    }
    sentences.push(&text[start..]);
    sentences
        .into_iter()
        .map(str::trim)
        .filter(|sentence| !sentence.is_empty())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::split;

    #[test]
    fn each_mark_stays_with_its_sentence() {
        assert_eq!(
            split("Can you hear me? I think so.  Wait… \n Go!"),
            ["Can you hear me?", "I think so.", "Wait…", "Go!"]
        );
    }

    #[test]
    fn a_mark_without_a_space_after_it_does_not_split() {
        assert_eq!(split("Version 2.5 is out"), ["Version 2.5 is out"]);
    }

    #[test]
    fn blank_text_has_no_sentences() {
        assert!(split(" \n ").is_empty());
    }
}
