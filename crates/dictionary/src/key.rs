/// Longest word looked up, in bytes.
pub const MAX_WORD_BYTES: usize = 255;

/// The one way a word is written to be found: `word_key` in tools/dictionary/build.py
/// does the same. Nothing when there is no word, or it is too long to be one.
pub fn word_key(word: &str) -> Option<String> {
    // Twice, because of the spaces and hyphens that go away.
    if word.len() > 2 * MAX_WORD_BYTES {
        return None;
    }
    let plain: String = word.chars().filter_map(plain_char).collect();
    let words: Vec<_> = plain.split_whitespace().collect();
    let key = words.join(" ").to_lowercase();
    matches!(key.len(), 1..=MAX_WORD_BYTES).then_some(key)
}

fn plain_char(one: char) -> Option<char> {
    match one {
        '\u{ad}' => None,
        '\u{2018}' | '\u{2019}' | '\u{2bc}' => Some('\''),
        _ => Some(one),
    }
}

#[cfg(test)]
mod tests {
    use super::{MAX_WORD_BYTES, word_key};

    #[test]
    fn ignores_case_spaces_and_the_kind_of_apostrophe() {
        for (word, key) in [
            (" Don\u{2019}t ", "don't"),
            ("give\n up", "give up"),
            ("beau\u{ad}tiful", "beautiful"),
            ("ÉCLAIR", "éclair"),
        ] {
            assert_eq!(word_key(word).as_deref(), Some(key));
        }
    }

    #[test]
    fn refuses_what_is_no_word() {
        let longest = "a".repeat(MAX_WORD_BYTES);
        assert_eq!(word_key(&longest).as_deref(), Some(longest.as_str()));
        for word in ["", "  \n", "\u{ad}", &format!("{longest}a")] {
            assert_eq!(word_key(word), None, "{word:?}");
        }
    }
}
