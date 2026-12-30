use readyomu_dictionary::stardict::StarDictError;

/// Why the dictionaries of the computer did not change.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShelfError {
    /// The dictionary itself is refused.
    Refused(StarDictError),
    /// The user has as many as there can be.
    Full,
    /// One with the same name and languages.
    AlreadyThere,
    /// The files of the user cannot be read.
    Unreadable,
    /// The folder of the app cannot be written.
    Disk,
    NotFound,
}

impl From<StarDictError> for ShelfError {
    fn from(error: StarDictError) -> Self {
        Self::Refused(error)
    }
}

impl ShelfError {
    /// Stable code the interface translates. Never rename one.
    pub const fn code(self) -> &'static str {
        match self {
            Self::Refused(error) => error.code(),
            Self::Full => "dictionary_shelf_full",
            Self::AlreadyThere => "dictionary_already_there",
            Self::Unreadable => "dictionary_unreadable",
            Self::Disk => "dictionary_disk",
            Self::NotFound => "dictionary_not_found",
        }
    }
}
