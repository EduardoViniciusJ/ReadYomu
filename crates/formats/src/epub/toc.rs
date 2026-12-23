//! Table of contents and list of printed pages: the EPUB 3 `nav` or the EPUB 2 NCX.

use quick_xml::events::{BytesStart, Event};

use super::xml::{attribute, local_name, push_reference, reader};

/// Links past this are dropped: a real table of contents has a few hundred.
const MAX_LINKS: usize = 10_000;

/// A link of the table of contents, before it is matched to a segment.
#[derive(Debug, PartialEq, Eq)]
pub struct Link {
    pub depth: u32,
    pub title: String,
    pub href: String,
}

/// The links of the `<nav epub:type="toc">`; other navs (landmarks, pages) are skipped.
pub fn nav_links(xhtml: &str) -> Vec<Link> {
    links_of_nav(xhtml, "toc")
}

/// The links of the `<nav epub:type="page-list">`.
pub fn page_nav_links(xhtml: &str) -> Vec<Link> {
    links_of_nav(xhtml, "page-list")
}

fn links_of_nav(xhtml: &str, kind: &str) -> Vec<Link> {
    let mut reader = reader(xhtml);
    let mut links = Vec::new();
    let (mut depth, mut nav_at, mut lists) = (0_usize, None, 0_u32);
    let mut open: Option<(String, String)> = None;
    loop {
        match reader.read_event() {
            Ok(Event::Start(element)) => {
                depth += 1;
                match local_name(&element).as_str() {
                    "nav" if nav_at.is_none() && links.is_empty() && is_kind(&element, kind) => {
                        nav_at = Some(depth);
                    }
                    "ol" if nav_at.is_some() => lists += 1,
                    "a" if nav_at.is_some() => {
                        open = Some((
                            attribute(&element, "href").unwrap_or_default(),
                            String::new(),
                        ));
                    }
                    _ => {}
                }
            }
            Ok(Event::End(element)) => {
                match element.local_name().as_ref() {
                    "nav" if nav_at == Some(depth) => nav_at = None,
                    "ol" if nav_at.is_some() => lists = lists.saturating_sub(1),
                    "a" => {
                        if let Some((href, title)) = open.take() {
                            push(&mut links, lists.saturating_sub(1), &title, href);
                        }
                    }
                    _ => {}
                }
                depth = depth.saturating_sub(1);
            }
            Ok(Event::Text(content)) => {
                if let Some((_, title)) = &mut open {
                    title.push_str(&content.xml10_content());
                }
            }
            Ok(Event::GeneralRef(reference)) => {
                if let Some((_, title)) = &mut open {
                    push_reference(title, &reference);
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            Ok(_) => {}
        }
    }
    links
}

fn is_kind(nav: &BytesStart, kind: &str) -> bool {
    attribute(nav, "type").is_some_and(|kinds| kinds.split_whitespace().any(|k| k == kind))
}

/// The `navPoint`s of the `navMap`, each with its label and `content src`.
pub fn ncx_links(ncx: &str) -> Vec<Link> {
    links_of_ncx(ncx, "navPoint")
}

/// The `pageTarget`s of the `pageList`, in the same shape.
pub fn ncx_page_links(ncx: &str) -> Vec<Link> {
    links_of_ncx(ncx, "pageTarget")
}

fn links_of_ncx(ncx: &str, point: &str) -> Vec<Link> {
    let mut reader = reader(ncx);
    let mut links = Vec::new();
    let (mut points, mut in_label, mut in_text) = (0_u32, false, false);
    let mut label = String::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(element)) => match element.local_name().as_ref() {
                name if name == point => {
                    points += 1;
                    label.clear();
                }
                "navLabel" => in_label = points > 0,
                "text" => in_text = in_label,
                "content" => content(&element, points, &mut label, &mut links),
                _ => {}
            },
            Ok(Event::Empty(element)) if element.local_name().as_ref() == "content" => {
                content(&element, points, &mut label, &mut links);
            }
            Ok(Event::End(element)) => match element.local_name().as_ref() {
                name if name == point => points = points.saturating_sub(1),
                "navLabel" => in_label = false,
                "text" => in_text = false,
                _ => {}
            },
            Ok(Event::Text(content)) if in_text => label.push_str(&content.xml10_content()),
            Ok(Event::GeneralRef(reference)) if in_text => push_reference(&mut label, &reference),
            Ok(Event::Eof) | Err(_) => break,
            Ok(_) => {}
        }
    }
    links
}

/// A label belongs to the first `content` after it: the next one has no title.
fn content(element: &BytesStart, points: u32, label: &mut String, links: &mut Vec<Link>) {
    if points == 0 {
        return;
    }
    let href = attribute(element, "src").unwrap_or_default();
    push(links, points - 1, &std::mem::take(label), href);
}

/// Longest title kept: a real one is a line; a longer one is a file trying to cost memory.
const MAX_TITLE_CHARS: usize = 1000;

/// Titles keep single spaces; a link without a title is skipped.
fn push(links: &mut Vec<Link>, depth: u32, title: &str, href: String) {
    let words = title.split_whitespace().collect::<Vec<_>>().join(" ");
    let title: String = words.chars().take(MAX_TITLE_CHARS).collect();
    if !title.is_empty() && links.len() < MAX_LINKS {
        links.push(Link { depth, title, href });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nav_outside_the_toc_and_links_without_title_are_skipped() {
        let nav = r#"<html><body>
            <nav epub:type="page-list"><ol><li><a href="p.xhtml">1</a></li></ol></nav>
            <nav epub:type="toc"><ol><li><a href="a.xhtml"> A&amp;B </a></li><li><a href="b.xhtml"/></li></ol></nav>
        </body></html>"#;
        let expected = Link {
            depth: 0,
            title: "A&B".into(),
            href: "a.xhtml".into(),
        };
        assert_eq!(nav_links(nav), [expected]);
    }
}
