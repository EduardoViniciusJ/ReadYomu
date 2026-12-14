use icu_normalizer::DecomposingNormalizerBorrowed;
use serde::Serialize;

/// File formats the library accepts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BookFormat {
    Epub,
    Pdf,
    Txt,
}

impl BookFormat {
    pub const fn tag(self) -> &'static str {
        match self {
            Self::Epub => "epub",
            Self::Pdf => "pdf",
            Self::Txt => "txt",
        }
    }

    pub fn from_tag(tag: &str) -> Option<Self> {
        [Self::Epub, Self::Pdf, Self::Txt]
            .into_iter()
            .find(|format| format.tag() == tag)
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum BookStatus {
    #[default]
    Unread,
    Reading,
    Finished,
}

impl BookStatus {
    pub const fn tag(self) -> &'static str {
        match self {
            Self::Unread => "unread",
            Self::Reading => "reading",
            Self::Finished => "finished",
        }
    }

    pub fn from_tag(tag: &str) -> Option<Self> {
        [Self::Unread, Self::Reading, Self::Finished]
            .into_iter()
            .find(|status| status.tag() == tag)
    }
}

/// A point in a book. `segment` is the EPUB chapter, the PDF page or 0 in a TXT;
/// `offset` is the UTF-16 unit inside it, or the height in the PDF page (0 to 1000).
/// The derived order is the reading order, so the fields must stay in this order.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct Location {
    pub segment: u32,
    pub offset: u32,
}

/// Lowercase text without accents: `Água` sorts before `Zebra` and equals `agua`.
pub fn sort_key(text: &str) -> String {
    DecomposingNormalizerBorrowed::new_nfd()
        .normalize(&text.to_lowercase())
        .chars()
        .filter(|c| !('\u{300}'..='\u{36F}').contains(c))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tags_round_trip_and_unknown_ones_are_refused() {
        for format in [BookFormat::Epub, BookFormat::Pdf, BookFormat::Txt] {
            assert_eq!(BookFormat::from_tag(format.tag()), Some(format));
        }
        for status in [
            BookStatus::Unread,
            BookStatus::Reading,
            BookStatus::Finished,
        ] {
            assert_eq!(BookStatus::from_tag(status.tag()), Some(status));
        }
        assert_eq!(BookFormat::from_tag("EPUB"), None);
        assert_eq!(BookStatus::from_tag(""), None);
    }

    #[test]
    fn locations_follow_the_reading_order() {
        let at = |segment, offset| Location { segment, offset };
        assert!(at(0, 900) < at(1, 0));
        assert!(at(2, 10) < at(2, 11));
    }

    #[test]
    fn sort_key_ignores_case_and_accents() {
        assert_eq!(sort_key("Água Viva"), "agua viva");
        assert_eq!(sort_key("CORAÇÃO"), sort_key("coracao"));
        // Already decomposed: `e` followed by a combining acute accent.
        assert_eq!(sort_key("Cafe\u{301}"), "cafe");
        assert_eq!(sort_key("東京"), "東京");
    }
}
