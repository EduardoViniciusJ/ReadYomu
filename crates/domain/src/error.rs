/// Why the domain refused an action.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DomainError {
    UnsupportedLanguage,
    RevisionExhausted,
}

impl DomainError {
    /// Stable code the interface translates. Never rename one.
    pub const fn code(self) -> &'static str {
        match self {
            Self::UnsupportedLanguage => "unsupported_language",
            Self::RevisionExhausted => "revision_exhausted",
        }
    }
}
