//! What the AI remembers between conversations: short facts of one book, and short
//! facts about the user that count in every book once the user accepts them.

use crate::DomainError;
use crate::invisible::{is_hidden, is_joiner, joiners_join};

/// UTF-16 units of one item, like `length` in JavaScript.
pub const MAX_MEMORY_UNITS: usize = 400;
/// Items of one book.
pub const MAX_BOOK_MEMORIES: usize = 30;
/// Items about the user, already accepted.
pub const MAX_USER_MEMORIES: usize = 15;
/// Items about the user that wait for an answer.
pub const MAX_PENDING_MEMORIES: usize = 5;

/// The text as it is kept: one paragraph, with single spaces. Refused when it has
/// characters the user would not see, which could hide an order to the AI.
pub fn check_memory(text: &str) -> Result<String, DomainError> {
    // Every kind of space, line breaks too: the AI often writes in lines.
    let words: Vec<&str> = text.split_whitespace().collect();
    let text = words.join(" ");
    if text.chars().any(is_hidden) {
        Err(DomainError::InvalidMemory)
    } else if text.chars().all(|c| c == ' ' || is_joiner(c)) {
        Err(DomainError::EmptyMemory)
    } else if !joiners_join(&text) {
        Err(DomainError::InvalidMemory)
    } else if text.encode_utf16().count() > MAX_MEMORY_UNITS {
        Err(DomainError::MemoryTooLong)
    } else {
        Ok(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_short_fact_is_kept_as_it_is() {
        for text in [
            "Did not get why Bentinho is jealous.",
            "Prefere respostas curtas. ❤️ 👩‍🎓",
            "می‌خواهم",
        ] {
            assert_eq!(check_memory(text), Ok(text.to_owned()));
        }
    }

    #[test]
    fn lines_and_runs_of_spaces_become_one_space() {
        let text = "  Likes\r\n\r\nshort\tanswers.\u{a0}\u{a0}\u{3000}Always.\n";
        assert_eq!(
            check_memory(text),
            Ok("Likes short answers. Always.".into())
        );
    }

    #[test]
    fn a_text_with_nothing_to_see_is_empty() {
        for text in ["", " \n\t ", "\u{a0}", "\u{200d}\u{200c}", "\u{fe0f}"] {
            assert_eq!(
                check_memory(text),
                Err(DomainError::EmptyMemory),
                "{text:?}"
            );
        }
    }

    #[test]
    fn the_limit_counts_utf16_units() {
        let full = "a".repeat(MAX_MEMORY_UNITS);
        assert_eq!(check_memory(&full), Ok(full.clone()));
        // An emoji counts as two.
        let emojis = "😀".repeat(MAX_MEMORY_UNITS / 2);
        assert_eq!(check_memory(&emojis), Ok(emojis.clone()));
        for over in [format!("{full}a"), format!("{emojis}a")] {
            assert_eq!(check_memory(&over), Err(DomainError::MemoryTooLong));
        }
        // What is left out does not count.
        assert_eq!(check_memory(&format!("  {full}\n")), Ok(full));
    }

    #[test]
    fn characters_the_user_cannot_see_are_refused() {
        for hidden in [
            '\0',        // control
            '\u{1b}',    // escape
            '\u{7f}',    // delete
            '\u{9b}',    // control of the upper half
            '\u{ad}',    // soft hyphen
            '\u{61c}',   // direction of the text
            '\u{115f}',  // blank letter
            '\u{180e}',  // zero width
            '\u{200b}',  // zero width space
            '\u{200e}',  // direction of the text
            '\u{202e}',  // shows the text backwards
            '\u{2060}',  // word joiner
            '\u{2066}',  // direction of the text
            '\u{3164}',  // blank letter
            '\u{fe00}',  // variant that shows nothing
            '\u{feff}',  // byte order mark
            '\u{ffa0}',  // blank letter
            '\u{fff9}',  // note between lines
            '\u{e0041}', // a "tag": an invisible A
            '\u{e0100}', // variant that shows nothing
        ] {
            let text = format!("Likes tea.{hidden}");
            let refused = check_memory(&text);
            assert_eq!(refused, Err(DomainError::InvalidMemory), "{hidden:?}");
        }
    }

    /// `Default_Ignorable_Code_Point` of Unicode 18, whole: what shows nothing. Then
    /// the marks that only arrange hieroglyphs.
    #[test]
    fn everything_unicode_says_shows_nothing_is_refused() {
        for range in [
            '\u{ad}'..='\u{ad}',
            '\u{34f}'..='\u{34f}',
            '\u{61c}'..='\u{61c}',
            '\u{115f}'..='\u{1160}',
            '\u{17b4}'..='\u{17b5}',
            '\u{180b}'..='\u{180f}',
            '\u{200b}'..='\u{200f}',
            '\u{202a}'..='\u{202e}',
            '\u{2060}'..='\u{206f}',
            '\u{3164}'..='\u{3164}',
            '\u{fe00}'..='\u{fe0f}',
            '\u{feff}'..='\u{feff}',
            '\u{ffa0}'..='\u{ffa0}',
            '\u{fff0}'..='\u{fff8}',
            '\u{1bca0}'..='\u{1bca3}',
            '\u{1d173}'..='\u{1d17a}',
            '\u{e0000}'..='\u{e0fff}',
            '\u{13430}'..='\u{1343f}',
        ] {
            let kept: Vec<char> = range
                .clone()
                .filter(|c| {
                    check_memory(&format!("Likes{c} tea.")) != Err(DomainError::InvalidMemory)
                })
                .collect();
            assert!(kept.is_empty(), "{range:?}: {kept:?}");
        }
    }

    /// Many of them in a row could spell a hidden order, one bit each.
    #[test]
    fn joiners_are_refused_where_they_join_nothing() {
        for text in [
            "Likes tea.\u{200c}\u{200d}\u{200c}\u{200c}",
            "Likes\u{200d} tea.",
            "Li\u{200c}kes tea.",
            "\u{200d}Likes tea.",
            "Likes tea.\u{fe0f}",
            "Likes tea\u{fe0e}\u{fe0f}.",
            "\u{645}\u{6cc}\u{200c}\u{200c}\u{62e}",
            "\u{645}\u{6cc}\u{200c}",
            "❤\u{fe0f}\u{fe0f}",
            "❤\u{fe0f}\u{200c}🔥",
            // Joiners after what has no variant, or that never joins.
            "Lives at 1\u{fe0f}2\u{fe0e}3\u{fe0f}",
            "1\u{fe0e}\u{20e3}",
            "a\u{e7}\u{fe0f}\u{e3}\u{fe0e}o",
            "\u{434}\u{200d}\u{430}\u{200c}\u{43c}",
            "\u{e7}\u{200d}\u{e3}o",
            "\u{645}\u{fe0f}\u{6cc}",
            "🔥\u{200d}\u{645}",
        ] {
            assert_eq!(
                check_memory(text),
                Err(DomainError::InvalidMemory),
                "{text:?}"
            );
        }
        for text in ["می‌خواهم", "👩‍🎓", "❤️‍🔥", "👩🏽‍🎓", "☎︎", "1️⃣", "ação", "क्‍ष", "©️"]
        {
            assert_eq!(check_memory(text), Ok(text.to_owned()), "{text:?}");
        }
    }

    #[test]
    fn everything_fits_in_one_answer_of_the_tools() {
        let most = (MAX_BOOK_MEMORIES + MAX_USER_MEMORIES) * MAX_MEMORY_UNITS;
        assert!(most <= 18_000, "{most}");
    }
}
