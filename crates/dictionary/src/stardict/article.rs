use super::text::{Breaks, plain_text, tidy};

/// The rest of a longer article is left out.
pub const MAX_ARTICLE_BYTES: usize = 64 * 1024;

/// Longest pronunciation, in characters.
const MAX_IPA: usize = 100;

/// What the dictionary says about a word, as plain text.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Article {
    pub ipa: Option<String>,
    pub text: String,
}

/// `types` is the one of the header. Pictures and sounds are left out.
pub fn read_article(bytes: &[u8], types: Option<&str>) -> Article {
    let mut article = Article::default();
    let mut rest = bytes;
    let mut types = types.map(|types| types.bytes().peekable());
    while !rest.is_empty() && article.text.len() < MAX_ARTICLE_BYTES {
        let (kind, last) = match &mut types {
            Some(types) => match types.next() {
                Some(kind) => (kind, types.peek().is_none()),
                None => break,
            },
            None => {
                let kind = rest[0];
                rest = &rest[1..];
                (kind, false)
            }
        };
        let (part, after) = split(rest, kind, last);
        rest = after;
        add(&mut article, kind, part);
    }
    article.text.truncate(cut(article.text.as_bytes()));
    article
}

/// One part and what comes after it. The last one of known types has no end.
fn split(bytes: &[u8], kind: u8, last: bool) -> (&[u8], &[u8]) {
    if last {
        return (bytes, &[]);
    }
    if kind.is_ascii_uppercase() {
        let Some((size, rest)) = bytes.split_first_chunk() else {
            return (&[], &[]);
        };
        let size = u32::from_be_bytes(*size) as usize;
        return rest.split_at_checked(size).unwrap_or((&[], &[]));
    }
    match bytes.iter().position(|byte| *byte == 0) {
        Some(end) => (&bytes[..end], &bytes[end + 1..]),
        None => (bytes, &[]),
    }
}

fn add(article: &mut Article, kind: u8, part: &[u8]) {
    let part = &part[..cut(part)];
    let text = String::from_utf8_lossy(part);
    let text = match kind {
        b't' | b'y' => {
            let ipa: String = tidy(&text).chars().take(MAX_IPA).collect();
            article.ipa = article.ipa.take().or((!ipa.is_empty()).then_some(ipa));
            return;
        }
        b'm' | b'l' | b'w' | b'n' => tidy(&text),
        b'h' => plain_text(&text, Breaks::Ignore),
        b'g' | b'x' | b'k' => plain_text(&text, Breaks::Keep),
        _ => return,
    };
    if !article.text.is_empty() && !text.is_empty() {
        article.text.push('\n');
    }
    article.text.push_str(&text);
}

/// Where to cut what is too long, without breaking a letter of UTF-8.
fn cut(bytes: &[u8]) -> usize {
    if bytes.len() <= MAX_ARTICLE_BYTES {
        return bytes.len();
    }
    let inside = |at: &usize| bytes[*at] & 0b1100_0000 == 0b1000_0000;
    (0..=MAX_ARTICLE_BYTES)
        .rev()
        .find(|at| !inside(at))
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::{Article, MAX_ARTICLE_BYTES, read_article};

    fn article(ipa: Option<&str>, text: &str) -> Article {
        Article {
            ipa: ipa.map(str::to_owned),
            text: text.to_owned(),
        }
    }

    #[test]
    fn the_same_types_for_all() {
        assert_eq!(
            read_article(b"ir\nandar", Some("m")),
            article(None, "ir\nandar")
        );
        assert_eq!(
            read_article(b"<b>ir</b>\n x", Some("h")),
            article(None, "ir x")
        );
        assert_eq!(
            read_article(b"<k>go</k>\nir", Some("x")),
            article(None, "go\nir")
        );
        let both = read_article("ɡoʊ\0ir".as_bytes(), Some("tm"));
        assert_eq!(both, article(Some("ɡoʊ"), "ir"));
    }

    #[test]
    fn a_type_in_each_part() {
        let bytes = "tɡoʊ\0mir\0h<i>andar</i>\0".as_bytes();
        assert_eq!(read_article(bytes, None), article(Some("ɡoʊ"), "ir\nandar"));
    }

    #[test]
    fn pictures_and_sounds_are_left_out() {
        let sound = [b"W".as_slice(), &3u32.to_be_bytes(), b"m\0m", b"mir\0"].concat();
        assert_eq!(read_article(&sound, None), article(None, "ir"));
        let picture = [&3u32.to_be_bytes(), b"m\0m".as_slice(), b"ir"].concat();
        assert_eq!(read_article(&picture, Some("Pm")), article(None, "ir"));
        assert_eq!(read_article(b"img:x.png\0", Some("r")), article(None, ""));
    }

    #[test]
    fn a_broken_article_gives_what_it_can() {
        assert_eq!(read_article(b"", None), article(None, ""));
        assert_eq!(read_article(b"W\xff\xff\xff\xffx", None), article(None, ""));
        assert_eq!(read_article(b"W\0", None), article(None, ""));
        assert_eq!(read_article(b"mir", None), article(None, "ir"));
        assert_eq!(
            read_article(b"ir \xff", Some("m")),
            article(None, "ir \u{fffd}")
        );
    }

    #[test]
    fn a_huge_article_is_cut() {
        let long = "é".repeat(MAX_ARTICLE_BYTES);
        let read = read_article(long.as_bytes(), Some("m"));
        assert_eq!(read.text, "é".repeat(MAX_ARTICLE_BYTES / 2));
        let parts = format!("m{long}\0").repeat(3);
        assert!(read_article(parts.as_bytes(), None).text.len() <= MAX_ARTICLE_BYTES);
    }
}
