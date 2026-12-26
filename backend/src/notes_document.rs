//! A Markdown file that the app keeps up to date and the user may also write in:
//! properties at the top, the generated block, the end marker and, below it, the user's
//! own text.

use sha2::{Digest, Sha256};

const FENCE: &str = "---";
const END: &str = "<!-- readyomu:end -->";
const ID: &str = "readyomu_id";
const HASH: &str = "readyomu_hash";

struct Document<'a> {
    /// The lines between the two fences.
    properties: Vec<&'a str>,
    /// Everything after the properties.
    rest: &'a str,
}

/// The book whose file this is, if the app wrote it. The start of the file is enough.
pub fn owner(text: &str) -> Option<String> {
    value(&parse(text)?.properties, ID).map(str::to_owned)
}

/// A file that does not exist yet.
pub fn new(book_id: &str, markdown: &str) -> String {
    render(&[], book_id, markdown, "")
}

/// The file with the new block, keeping what the user added around it. `None` when the
/// user changed the block itself, which must not be lost.
pub fn update(old: &str, book_id: &str, markdown: &str) -> Option<String> {
    let document = parse(old)?;
    let (block, tail) = split_at_line(document.rest, END)?;
    if value(&document.properties, HASH)? != hash(block) {
        return None;
    }
    Some(render(&document.properties, book_id, markdown, tail))
}

fn parse(text: &str) -> Option<Document<'_>> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let (first, after) = text.split_once('\n')?;
    if first.trim_end() != FENCE {
        return None;
    }
    let (properties, rest) = split_at_line(after, FENCE)?;
    Some(Document {
        properties: properties.lines().collect(),
        rest,
    })
}

/// What comes before and after the first line that is exactly `wanted`.
fn split_at_line<'a>(text: &'a str, wanted: &str) -> Option<(&'a str, &'a str)> {
    let mut start = 0;
    for line in text.split_inclusive('\n') {
        if line.trim_end() == wanted {
            return Some((&text[..start], &text[start + line.len()..]));
        }
        start += line.len();
    }
    None
}

fn value<'a>(properties: &[&'a str], key: &str) -> Option<&'a str> {
    properties.iter().find_map(|line| {
        let value = line.strip_prefix(key)?.strip_prefix(':')?;
        Some(value.trim().trim_matches(['"', '\'']))
    })
}

fn render(properties: &[&str], book_id: &str, markdown: &str, tail: &str) -> String {
    let id = format!("{ID}: {book_id}");
    let hash = format!("{HASH}: {}", hash(markdown));
    let mut lines: Vec<&str> = properties.to_vec();
    for (key, line) in [(ID, id.as_str()), (HASH, hash.as_str())] {
        let is_key = |old: &&str| old.strip_prefix(key).is_some_and(|r| r.starts_with(':'));
        match lines.iter().position(is_key) {
            Some(at) => lines[at] = line,
            None => lines.push(line),
        }
    }
    let properties = lines.join("\n");
    format!("{FENCE}\n{properties}\n{FENCE}\n\n{markdown}\n{END}\n{tail}")
}

/// The same for the same words, whatever the line endings an editor saved.
fn hash(block: &str) -> String {
    let block = block.replace("\r\n", "\n");
    Sha256::digest(block.trim().as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}
