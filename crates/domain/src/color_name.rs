//! What a highlight color means to the user, such as "Definition".

use crate::DomainError;
use crate::invisible::{is_hidden, joiners_join};

/// UTF-16 units of one name, like `length` in JavaScript.
pub const MAX_COLOR_NAME_UNITS: usize = 30;

/// The name as it is kept: one line, with single spaces. `None` when there is nothing in
/// it, which takes the name away. Refused when it has characters the user would not see:
/// the AI reads the names too.
pub fn check_color_name(name: &str) -> Result<Option<String>, DomainError> {
    let words: Vec<&str> = name.split_whitespace().collect();
    let name = words.join(" ");
    if name.is_empty() {
        Ok(None)
    } else if name.chars().any(is_hidden) || !joiners_join(&name) {
        Err(DomainError::InvalidColorName)
    } else if name.encode_utf16().count() > MAX_COLOR_NAME_UNITS {
        Err(DomainError::ColorNameTooLong)
    } else {
        Ok(Some(name))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn refused(name: &str) -> &'static str {
        check_color_name(name).expect_err(name).code()
    }

    #[test]
    fn a_short_name_is_kept_as_it_is() {
        for name in ["Definição", "To review ❤️", "*_1_*", "می‌خواهم"] {
            assert_eq!(check_color_name(name), Ok(Some(name.to_owned())));
        }
    }

    #[test]
    fn lines_and_runs_of_spaces_become_one_space() {
        let name = "  Main\r\n\tidea\u{a0}\u{3000}here ";
        assert_eq!(
            check_color_name(name),
            Ok(Some("Main idea here".to_owned()))
        );
    }

    #[test]
    fn nothing_but_spaces_is_no_name() {
        for name in ["", "   ", "\n\t", "\u{a0}"] {
            assert_eq!(check_color_name(name), Ok(None), "{name:?}");
        }
    }

    #[test]
    fn the_limit_counts_utf16_units() {
        let full = "a".repeat(MAX_COLOR_NAME_UNITS);
        assert_eq!(check_color_name(&full), Ok(Some(full.clone())));
        assert_eq!(refused(&format!("{full}a")), "color_name_too_long");
        // An emoji counts as two.
        let emojis = "😀".repeat(MAX_COLOR_NAME_UNITS / 2);
        assert_eq!(check_color_name(&emojis), Ok(Some(emojis.clone())));
        assert_eq!(refused(&format!("{emojis}a")), "color_name_too_long");
        // What is left out does not count.
        assert_eq!(check_color_name(&format!("  {full}\n")), Ok(Some(full)));
    }

    /// The AI reads the names: a hidden text could carry an order to it.
    #[test]
    fn characters_the_user_cannot_see_are_refused() {
        for name in [
            "Idea\0",
            "Idea\u{1b}",
            "Idea\u{200b}",
            "Idea\u{202e}",
            "Idea\u{e0041}",
            "Idea\u{200d}",
            "\u{200d}",
        ] {
            assert_eq!(refused(name), "invalid_color_name", "{name:?}");
        }
    }
}
