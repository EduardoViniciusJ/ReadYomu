//! A request as the user reads it: nothing in it may hide the rest. Only what is shown
//! changes, never what the program runs.

use serde::Serialize;

use crate::invisible::{is_hidden, is_joiner};

/// Blank lines in a row that are still shown.
const MAX_BLANK_LINES: usize = 3;
/// Spaces in a row that are still shown: more than any script is indented.
const MAX_SPACES: usize = 32;

/// What was left out because it shows nothing and pushes the rest away.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Cut {
    pub lines: usize,
    pub spaces: usize,
}

/// Every character that shows nothing as its code. Line breaks, tabs and spaces are seen.
pub(super) fn visible(text: &str) -> String {
    let mut shown = String::with_capacity(text.len());
    for c in text.chars() {
        // The last two break the line only for some programs.
        let hides = is_hidden(c) || is_joiner(c) || matches!(c, '\u{2028}' | '\u{2029}');
        if hides && !matches!(c, '\n' | '\t') {
            shown.extend(c.escape_unicode());
        } else {
            shown.push(c);
        }
    }
    shown
}

/// `text` as `visible`, with how many blank lines (`[⋮ 97]`) and spaces (`[… 300]`) there
/// were where too many are left out.
pub(super) fn shortened(text: &str, cut: &mut Cut) -> String {
    let mut lines = Vec::new();
    let mut blank = Vec::new();
    for line in text.split('\n') {
        if line.trim().is_empty() {
            blank.push(line);
        } else {
            add_blank(&mut lines, &mut blank, cut);
            lines.push(without_long_spaces(&visible(line), cut));
        }
    }
    add_blank(&mut lines, &mut blank, cut);
    lines.join("\n")
}

fn add_blank(lines: &mut Vec<String>, blank: &mut Vec<&str>, cut: &mut Cut) {
    if blank.len() > MAX_BLANK_LINES {
        cut.lines += blank.len();
        lines.push(format!("[⋮ {}]", blank.len()));
        blank.clear();
    }
    let few = blank.drain(..);
    lines.extend(few.map(|line| without_long_spaces(&visible(line), cut)));
}

fn without_long_spaces(line: &str, cut: &mut Cut) -> String {
    let mut shown = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(start) = rest.find(char::is_whitespace) {
        let (before, from) = rest.split_at(start);
        let end = from.find(|c: char| !c.is_whitespace());
        let (spaces, after) = from.split_at(end.unwrap_or(from.len()));
        shown.push_str(before);
        let count = spaces.chars().count();
        if count > MAX_SPACES {
            cut.spaces += count;
            shown.push_str(&format!("[… {count}]"));
        } else {
            shown.push_str(spaces);
        }
        rest = after;
    }
    shown + rest
}
