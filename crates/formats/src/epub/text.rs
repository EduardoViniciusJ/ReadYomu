//! The text of a chapter: what the page shows, in the same order.

use quick_xml::events::Event;

use super::xml::{local_name, push_reference, reader};

/// The text of `<body>`, as `textContent` gives it once the reader empties
/// `<script>` and `<style>` (T10): their contents are left out, nothing else.
/// A malformed file keeps the text read before the error.
pub fn body_text(xhtml: &str) -> String {
    let mut reader = reader(xhtml);
    let mut text = String::new();
    let mut in_body = false;
    let mut hidden = 0_usize;
    loop {
        match reader.read_event() {
            Ok(Event::Start(element)) => match local_name(&element).as_str() {
                "body" => in_body = true,
                "script" | "style" if in_body => hidden += 1,
                _ => {}
            },
            Ok(Event::End(element)) => match element.local_name().as_ref() {
                "body" => in_body = false,
                "script" | "style" => hidden = hidden.saturating_sub(1),
                _ => {}
            },
            Ok(Event::Text(content)) if in_body && hidden == 0 => {
                text.push_str(&content.xml10_content());
            }
            Ok(Event::CData(content)) if in_body && hidden == 0 => {
                text.push_str(&content);
            }
            Ok(Event::GeneralRef(reference)) if in_body && hidden == 0 => {
                push_reference(&mut text, &reference);
            }
            Ok(Event::Eof) | Err(_) => break,
            Ok(_) => {}
        }
    }
    text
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
