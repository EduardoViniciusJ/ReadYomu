//! Names inside the zip. They are only ever keys of the zip, never disk paths.

/// Refuses names that would escape a folder if anyone ever wrote them to disk:
/// `..`, absolute, drive letters, backslashes and NUL.
pub fn is_safe_entry_name(name: &str) -> bool {
    if name.starts_with('/') || name.contains(['\\', '\0']) {
        return false;
    }
    let mut components = name.split('/');
    let first = components.next().unwrap_or_default();
    !first.contains(':') && first != ".." && components.all(|part| part != "..")
}

/// Folder of an entry, with its trailing `/`, or empty at the root.
pub fn dir_of(path: &str) -> &str {
    path.rfind('/').map_or("", |slash| &path[..=slash])
}

/// Resolves a link found in a book file located in `base_dir` into an entry
/// name and fragment. `None` for remote links and for anything above the root.
pub fn resolve(base_dir: &str, href: &str) -> Option<(String, Option<String>)> {
    let (path, fragment) = match href.split_once('#') {
        Some((path, fragment)) => (path, Some(fragment).filter(|f| !f.is_empty())),
        None => (href, None),
    };
    if path.is_empty() || path.starts_with('/') || has_scheme(path) {
        return None;
    }
    let decoded = percent_decode(path);
    let mut parts: Vec<&str> = base_dir.split('/').filter(|p| !p.is_empty()).collect();
    for part in decoded.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(part),
        }
    }
    Some((parts.join("/"), fragment.map(percent_decode)))
}

fn has_scheme(path: &str) -> bool {
    path.split_once(':')
        .is_some_and(|(scheme, _)| !scheme.contains('/'))
}

/// `%20` and friends. A malformed sequence stays as it is.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = bytes.get(i + 1..i + 3).and_then(|pair| {
            std::str::from_utf8(pair)
                .ok()
                .and_then(|h| u8::from_str_radix(h, 16).ok())
        });
        match (bytes[i], hex) {
            (b'%', Some(byte)) => {
                out.push(byte);
                i += 3;
            }
            (byte, _) => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_names() {
        for name in [
            "mimetype",
            "OEBPS/Text/a b.xhtml",
            "a/..b/c",
            "a/b..",
            "a/b:c",
        ] {
            assert!(is_safe_entry_name(name), "{name}");
        }
        for name in [
            "..",
            "../a",
            "a/../../b",
            "/a",
            "a\\b",
            "C:/a",
            "C:a",
            "a\0",
        ] {
            assert!(!is_safe_entry_name(name), "{name}");
        }
    }

    #[test]
    fn links_resolve_inside_the_book_only() {
        let at = |base, href| resolve(base, href);
        let found = |path: &str, fragment: Option<&str>| {
            Some((path.to_owned(), fragment.map(str::to_owned)))
        };
        assert_eq!(
            at("OEBPS/", "Text/a%201.xhtml"),
            found("OEBPS/Text/a 1.xhtml", None)
        );
        assert_eq!(
            at("OEBPS/Text/", "../b.xhtml#x"),
            found("OEBPS/b.xhtml", Some("x"))
        );
        assert_eq!(at("", "./a.xhtml#"), found("a.xhtml", None));
        assert_eq!(at("OEBPS/", "../../a.xhtml"), None);
        assert_eq!(at("OEBPS/", "https://evil.example/a"), None);
        assert_eq!(at("OEBPS/", "javascript:alert(1)"), None);
        assert_eq!(at("OEBPS/", "/etc/passwd"), None);
        assert_eq!(at("OEBPS/", "#only-fragment"), None);
        assert_eq!(at("OEBPS/", "a%zz.xhtml"), found("OEBPS/a%zz.xhtml", None));
    }

    #[test]
    fn folder_of_an_entry() {
        assert_eq!(dir_of("OEBPS/content.opf"), "OEBPS/");
        assert_eq!(dir_of("content.opf"), "");
    }
}
