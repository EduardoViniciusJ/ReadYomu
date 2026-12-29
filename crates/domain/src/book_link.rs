//! The address that opens the app at a highlight or a note. It comes from outside the
//! app, so only the exact form written here is accepted: ids, never a path or a command.

/// The scheme the system hands to the app.
pub const BOOK_LINK_SCHEME: &str = "readyomu";
/// What every link starts with: the scheme and the one thing a link can ask for.
const PREFIX: &str = "readyomu://open/";
const HIGHLIGHT: &str = "highlight";
const NOTE: &str = "note";

/// What the link points at, inside its book.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LinkTarget {
    Highlight(String),
    Note(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BookLink {
    /// The id of the book.
    pub book: String,
    pub target: LinkTarget,
}

impl BookLink {
    /// `None` for anything but the form [`BookLink::url`] writes.
    pub fn parse(url: &str) -> Option<Self> {
        let mut parts = url.strip_prefix(PREFIX)?.split('/');
        let (book, kind, id) = (parts.next()?, parts.next()?, parts.next()?);
        if parts.next().is_some() || !is_id(book) || !is_id(id) {
            return None;
        }
        let target = match kind {
            HIGHLIGHT => LinkTarget::Highlight(id.into()),
            NOTE => LinkTarget::Note(id.into()),
            _ => return None,
        };
        Some(Self {
            book: book.into(),
            target,
        })
    }

    pub fn url(&self) -> String {
        let (kind, id) = match &self.target {
            LinkTarget::Highlight(id) => (HIGHLIGHT, id),
            LinkTarget::Note(id) => (NOTE, id),
        };
        format!("{PREFIX}{}/{kind}/{id}", self.book)
    }
}

/// The form of the ids of the database: lower case hexadecimal, `8-4-4-4-12`.
fn is_id(text: &str) -> bool {
    text.len() == 36
        && text.bytes().enumerate().all(|(at, byte)| match at {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => matches!(byte, b'0'..=b'9' | b'a'..=b'f'),
        })
}

#[cfg(test)]
mod tests;
