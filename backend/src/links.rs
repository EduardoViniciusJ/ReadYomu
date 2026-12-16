//! Web links of the books. They come from files nobody checked, so only plain
//! http(s) addresses leave the app, and only after the user agreed in the window.

use tauri::Url;

/// The longest address accepted, in bytes.
const MAX_LEN: usize = 2_048;

/// Opens the link in the system browser.
pub fn open(url: &str) -> Result<(), &'static str> {
    let url = checked(url).ok_or("invalid_link")?;
    open::that_detached(url.as_str()).map_err(|_| "link_not_opened")
}

/// No other scheme (files, settings, programs) and no credentials.
fn checked(url: &str) -> Option<Url> {
    if url.len() > MAX_LEN {
        return None;
    }
    let url = Url::parse(url).ok()?;
    let web = matches!(url.scheme(), "http" | "https");
    let anonymous = url.username().is_empty() && url.password().is_none();
    (web && anonymous).then_some(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn web_links_are_accepted_and_normalized() {
        for (url, expected) in [
            ("https://example.com", "https://example.com/"),
            (
                "HTTP://Example.com/a?b=1&c=%25#d",
                "http://example.com/a?b=1&c=%25#d",
            ),
            (
                "https://example.com/a b\"c",
                "https://example.com/a%20b%22c",
            ),
        ] {
            assert_eq!(checked(url).unwrap().as_str(), expected);
        }
    }
}
