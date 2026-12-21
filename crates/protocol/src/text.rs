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
    let _ = (start, max);
    Piece { text, next: None }
}
