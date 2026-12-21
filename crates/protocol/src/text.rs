/// A piece of a long text and where the next one starts, in characters.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Piece<'a> {
    pub text: &'a str,
    /// `None` when the text ends in this piece.
    pub next: Option<usize>,
}

/// Up to `max` characters of `text`, from the character `start`. A character is
/// never cut in half.
pub fn piece(text: &str, start: usize, max: usize) -> Piece<'_> {
    let begin = text
        .char_indices()
        .nth(start)
        .map_or(text.len(), |(at, _)| at);
    let rest = &text[begin..];
    match rest.char_indices().nth(max) {
        Some((end, _)) => Piece {
            text: &rest[..end],
            next: Some(start + max),
        },
        None => Piece {
            text: rest,
            next: None,
        },
    }
}
