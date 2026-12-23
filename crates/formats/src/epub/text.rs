//! The text of a chapter: what the page shows, in the same order.

use std::collections::{HashMap, HashSet};

use quick_xml::events::{BytesStart, Event};

use super::xml::{attribute, local_name, push_reference, reader};

/// Where an element starts in the text: the byte in the string and the UTF-16 unit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Start {
    pub byte: usize,
    pub unit: usize,
}

/// The text of `<body>`, as `textContent` gives it once the reader empties
/// `<script>` and `<style>` (T10): their contents are left out, nothing else.
/// A malformed file keeps the text read before the error.
pub fn body_text(xhtml: &str) -> String {
    body_text_with_starts(xhtml, &HashSet::new()).0
}

/// The same text, and where each element of `wanted` (by `id`) starts in it; the first
/// one wins if an id repeats, and an id that is not in the body is not in the answer.
pub fn body_text_with_starts(
    xhtml: &str,
    wanted: &HashSet<&str>,
) -> (String, HashMap<String, Start>) {
    let mut body = Body::new(wanted);
    let mut reader = reader(xhtml);
    let mut hidden = 0_usize;
    loop {
        match reader.read_event() {
            Ok(Event::Start(element)) => {
                match local_name(&element).as_str() {
                    "body" => body.open = true,
                    "script" | "style" if body.open => hidden += 1,
                    _ => {}
                }
                body.start_of(&element);
            }
            Ok(Event::Empty(element)) => body.start_of(&element),
            Ok(Event::End(element)) => match element.local_name().as_ref() {
                "body" => body.open = false,
                "script" | "style" => hidden = hidden.saturating_sub(1),
                _ => {}
            },
            Ok(Event::Text(content)) if body.open && hidden == 0 => {
                body.push(&content.xml10_content());
            }
            Ok(Event::CData(content)) if body.open && hidden == 0 => body.push(&content),
            Ok(Event::GeneralRef(reference)) if body.open && hidden == 0 => {
                let mut text = String::new();
                push_reference(&mut text, &reference);
                body.push(&text);
            }
            Ok(Event::Eof) | Err(_) => break,
            Ok(_) => {}
        }
    }
    (body.text, body.starts)
}

/// The text read so far; it counts UTF-16 units only when someone asked where an id is.
struct Body<'a> {
    text: String,
    units: usize,
    open: bool,
    wanted: &'a HashSet<&'a str>,
    starts: HashMap<String, Start>,
}

impl<'a> Body<'a> {
    fn new(wanted: &'a HashSet<&'a str>) -> Self {
        Self {
            text: String::new(),
            units: 0,
            open: false,
            wanted,
            starts: HashMap::new(),
        }
    }

    fn push(&mut self, chunk: &str) {
        self.text.push_str(chunk);
        if !self.wanted.is_empty() {
            self.units += chunk.encode_utf16().count();
        }
    }

    fn start_of(&mut self, element: &BytesStart) {
        if !self.open || self.wanted.is_empty() {
            return;
        }
        let Some(id) = attribute(element, "id") else {
            return;
        };
        if self.wanted.contains(id.as_str()) {
            let start = Start {
                byte: self.text.len(),
                unit: self.units,
            };
            self.starts.entry(id).or_insert(start);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The same cases run in the interface (`bodyText.test.ts`): positions and
    /// search results are offsets in this text, so both sides must agree on it.
    #[test]
    fn text_is_the_one_the_page_shows() {
        let cases = include_str!("../../tests/body_text.json");
        let cases: Vec<serde_json::Value> = serde_json::from_str(cases).unwrap();
        for case in cases {
            let body = case["body"].as_str().unwrap();
            let xhtml = format!(
                "<?xml version=\"1.0\"?><html xmlns=\"http://www.w3.org/1999/xhtml\">\
                 <head><title>T</title></head><body>{body}</body></html>"
            );
            assert_eq!(body_text(&xhtml), case["text"], "{}", case["name"]);
        }
    }

    #[test]
    fn whitespace_between_tags_is_kept_like_in_the_page() {
        let xhtml = "<html><body>\n<p>a</p>\r\n<p>b</p></body></html>";
        assert_eq!(body_text(xhtml), "\na\nb");
    }

    #[test]
    fn nested_and_empty_scripts() {
        let xhtml = "<body><script/>a<style>x<script>y</script>z</style>b</body>";
        assert_eq!(body_text(xhtml), "ab");
    }

    #[test]
    fn cdata_is_text() {
        assert_eq!(body_text("<body><![CDATA[a<b]]></body>"), "a<b");
    }
}
