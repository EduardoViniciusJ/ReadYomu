/// What to do with the line breaks of the source.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Breaks {
    Keep,
    /// As a page does.
    Ignore,
}

/// Elements whose content is not for reading.
const HIDDEN: [&str; 2] = ["script", "style"];
/// Elements that start and end in a line of their own.
const BLOCKS: [&str; 17] = [
    "blockquote",
    "dd",
    "def",
    "div",
    "dl",
    "dt",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "hr",
    "ol",
    "p",
    "tr",
    "ul",
];

/// Starts each item of a list.
const BULLET: &str = "• ";

/// The text of something with markup, without any of it.
pub fn plain_text(markup: &str, breaks: Breaks) -> String {
    let mut text = String::new();
    let mut rest = markup;
    while let Some(at) = rest.find(['<', '&']) {
        push(&mut text, &rest[..at], breaks);
        rest = &rest[at..];
        rest = if rest.starts_with('&') {
            entity(&mut text, rest)
        } else if let Some(after) = rest.strip_prefix("<!--") {
            after.find("-->").map_or("", |end| &after[end + 3..])
        } else if is_tag(rest) {
            let Some(end) = rest.find('>') else {
                // No tag ends from here on.
                break;
            };
            element(&mut text, &rest[1..end], &rest[end + 1..])
        } else {
            text.push('<');
            &rest[1..]
        };
    }
    push(&mut text, rest, breaks);
    tidy(&text)
}

fn push(text: &mut String, piece: &str, breaks: Breaks) {
    match breaks {
        Breaks::Keep => text.push_str(piece),
        Breaks::Ignore => text.push_str(&piece.replace(['\n', '\r'], " ")),
    }
}

/// `3 < 5` has no tag.
fn is_tag(rest: &str) -> bool {
    let next = rest[1..].chars().next();
    next.is_some_and(|next| next.is_ascii_alphabetic() || matches!(next, '/' | '!' | '?'))
}

/// Writes what a tag does to the text. Gives what comes after it.
fn element<'a>(text: &mut String, tag: &str, after: &'a str) -> &'a str {
    let closing = tag.starts_with('/');
    let name = tag.trim_start_matches('/');
    let end = name.find(|letter: char| !letter.is_ascii_alphanumeric());
    let name = name[..end.unwrap_or(name.len())].to_ascii_lowercase();
    match name.as_str() {
        name if !closing && HIDDEN.contains(&name) => return skip(name, after),
        "li" => {
            new_line(text);
            if !closing && !text.ends_with(BULLET) {
                text.push_str(BULLET);
            }
        }
        "br" => text.push('\n'),
        "td" | "th" => text.push(' '),
        name if BLOCKS.contains(&name) => new_line(text),
        _ => {}
    }
    after
}

fn new_line(text: &mut String) {
    if !text.is_empty() && !text.ends_with('\n') && !text.ends_with(BULLET) {
        text.push('\n');
    }
}

/// What comes after the element closes: nothing, if it never does.
fn skip<'a>(name: &str, after: &'a str) -> &'a str {
    let mut rest = after;
    while let Some(at) = rest.find("</") {
        rest = &rest[at + 2..];
        let closes = rest
            .get(..name.len())
            .is_some_and(|found| found.eq_ignore_ascii_case(name));
        if closes {
            return rest.find('>').map_or("", |end| &rest[end + 1..]);
        }
    }
    ""
}

/// Writes the character an entity stands for, or the entity as it is. Gives the rest.
fn entity<'a>(text: &mut String, rest: &'a str) -> &'a str {
    // The longest of the known ones is shorter than this.
    let end = rest.bytes().take(12).position(|byte| byte == b';');
    let decoded = end.and_then(|end| Some((decode(&rest[1..end])?, &rest[end + 1..])));
    let (letter, rest) = decoded.unwrap_or(('&', &rest[1..]));
    text.push(letter);
    rest
}

fn decode(name: &str) -> Option<char> {
    if let Some(number) = name.strip_prefix('#') {
        let code = match number.strip_prefix(['x', 'X']) {
            Some(hexadecimal) => u32::from_str_radix(hexadecimal, 16),
            None => number.parse(),
        };
        return char::from_u32(code.ok()?).filter(|letter| *letter != '\0');
    }
    Some(match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => ' ',
        "ndash" => '–',
        "mdash" => '—',
        "hellip" => '…',
        "lsquo" => '‘',
        "rsquo" => '’',
        "ldquo" => '“',
        "rdquo" => '”',
        "middot" => '·',
        "deg" => '°',
        _ => return None,
    })
}

/// Without spaces around the lines, characters nobody sees, or two empty lines in a row.
pub fn tidy(text: &str) -> String {
    let mut tidied = String::new();
    let mut empty = 0;
    for line in text.lines() {
        let line: String = line
            .chars()
            .filter(|letter| letter.is_whitespace() || !hidden(*letter))
            .collect();
        let mut words = line.split_whitespace().peekable();
        if words.peek().is_none() || line.trim() == BULLET.trim() {
            empty += 1;
            continue;
        }
        if !tidied.is_empty() {
            tidied.push_str(if empty > 0 { "\n\n" } else { "\n" });
        }
        empty = 0;
        for (position, word) in words.enumerate() {
            if position > 0 {
                tidied.push(' ');
            }
            tidied.push_str(word);
        }
    }
    tidied
}

/// Control characters, and the ones that turn the direction of the text around.
fn hidden(letter: char) -> bool {
    letter.is_control()
        || matches!(letter, '\u{200b}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
}

#[cfg(test)]
mod tests {
    use super::{Breaks::*, plain_text, tidy};

    #[test]
    fn markup_becomes_text() {
        for (html, text) in [
            ("<b>go</b> <i class=\"x\">v.</i>", "go v."),
            ("<p>one</p><p>two</p>", "one\ntwo"),
            ("one<br>two<BR/>three", "one\ntwo\nthree"),
            ("<ul><li>one</li><li>two</li></ul>", "• one\n• two"),
            (
                "<ul><li><div>one</div></li><li><ul><li>two</li></ul></li><li> </li></ul>",
                "• one\n• two",
            ),
            ("one\n  two", "one two"),
            (
                "a &lt;b&gt; &amp; c&#39;s &#x2014; &nbsp;d &eacute; &",
                "a <b> & c's — d &eacute; &",
            ),
            ("3 < 5 and 7 > 6", "3 < 5 and 7 > 6"),
            ("a <!-- <b>x</b> --> b", "a b"),
        ] {
            assert_eq!(plain_text(html, Ignore), text, "{html}");
        }
        assert_eq!(plain_text("<k>go</k>\nir\n", Keep), "go\nir");
    }

    #[test]
    fn code_and_styles_disappear() {
        for html in [
            "a<script>alert('<b>')</script>b",
            "a<SCRIPT src=x>alert(1)</SCRIPT >b",
            "a<style>p { color: red }</style>b",
            "a<img src=x onerror=alert(1)>b",
        ] {
            assert_eq!(plain_text(html, Ignore), "ab", "{html}");
        }
        assert_eq!(plain_text("a<script>alert(1)", Ignore), "a");
        assert_eq!(plain_text("a<!-- b", Ignore), "a");
    }

    #[test]
    fn what_is_written_as_text_never_becomes_markup() {
        let text = plain_text("&lt;script&gt;x&lt;/script&gt;", Ignore);
        assert_eq!(text, "<script>x</script>");
        assert_eq!(plain_text("&amp;lt;", Ignore), "&lt;");
    }

    #[test]
    fn broken_markup_ends() {
        let text = "<".repeat(60_000);
        assert_eq!(plain_text(&text, Ignore), text);
        assert_eq!(plain_text(&"<a".repeat(3), Ignore), "<a<a<a");
        assert_eq!(
            plain_text("&#0;&#xD800;&#99999999999;x", Ignore),
            "&#0;&#xD800;&#99999999999;x"
        );
    }

    #[test]
    fn tidies_what_was_already_text() {
        assert_eq!(
            tidy("  a \r\n\r\n\r\n\n b\tc\0\u{7}\u{202e} \n"),
            "a\n\nb c"
        );
    }
}
