//! Characters the user would not see in a text that the AI reads: they could hide an
//! order to it.

/// Shows nothing alone, but some languages and emojis need it between letters.
pub(crate) const fn is_joiner(c: char) -> bool {
    matches!(c, '\u{200c}' | '\u{200d}' | '\u{fe0e}' | '\u{fe0f}')
}

/// Whether every joiner has something to join. Loose ones, several in a row, or after a
/// character they do not change, show nothing and could spell a hidden text.
pub(crate) fn joiners_join(text: &str) -> bool {
    let chars: Vec<char> = text.chars().collect();
    let is = |at: Option<usize>, kind: fn(char) -> bool| {
        at.and_then(|at| chars.get(at)).is_some_and(|c| kind(*c))
    };
    chars.iter().enumerate().all(|(at, c)| {
        let (before, after) = (at.checked_sub(1), Some(at + 1));
        let in_a_word = is(before, joins_letters) && is(after, joins_letters);
        match c {
            '\u{200c}' => in_a_word,
            // Also between emojis, the first one maybe with its variant.
            '\u{200d}' => {
                let emoji = is(before, is_symbol) || is(before, |c| c == '\u{fe0f}');
                in_a_word || (emoji && is(after, is_symbol))
            }
            '\u{fe0e}' => is(before, is_symbol),
            // A number on a key is an emoji too.
            '\u{fe0f}' => {
                let key = is(before, |c| matches!(c, '0'..='9' | '#' | '*'));
                is(before, is_symbol) || (key && is(after, |c| c == '\u{20e3}'))
            }
            _ => true,
        }
    })
}

/// Of a script whose letters change with a joiner: from Arabic to Sinhala, then
/// Burmese, Khmer and Mongolian.
const fn joins_letters(c: char) -> bool {
    matches!(c, '\u{600}'..='\u{dff}' | '\u{1000}'..='\u{109f}' | '\u{1780}'..='\u{18af}')
}

/// Where Unicode keeps the emojis and the symbols that have two forms.
const fn is_symbol(c: char) -> bool {
    matches!(
        c,
        '©' | '®'
            | '\u{203c}'
            | '\u{2049}'
            | '\u{2122}'
            | '\u{2139}'
            | '\u{2190}'..='\u{2bff}'
            | '\u{3030}'
            | '\u{303d}'
            | '\u{3297}'
            | '\u{3299}'
            | '\u{1f000}'..='\u{1faff}'
    )
}

/// Shows nothing, or changes how the text around it shows: every
/// `Default_Ignorable_Code_Point` of Unicode 18, and a few more that show nothing.
pub(crate) fn is_hidden(c: char) -> bool {
    let shows_nothing = matches!(
        c,
        '\u{ad}'
            | '\u{34f}'
            | '\u{61c}'
            | '\u{115f}'..='\u{1160}'
            | '\u{17b4}'..='\u{17b5}'
            | '\u{180b}'..='\u{180f}'
            | '\u{200b}'..='\u{200f}'
            | '\u{202a}'..='\u{202e}'
            | '\u{2060}'..='\u{206f}'
            | '\u{2800}'
            | '\u{3164}'
            | '\u{fe00}'..='\u{fe0f}'
            | '\u{feff}'
            | '\u{ffa0}'
            | '\u{fff0}'..='\u{fffb}'
            | '\u{13430}'..='\u{1343f}'
            | '\u{1bca0}'..='\u{1bca3}'
            | '\u{1d173}'..='\u{1d17a}'
            | '\u{e0000}'..='\u{e0fff}'
    );
    c.is_control() || (shows_nothing && !is_joiner(c))
}
