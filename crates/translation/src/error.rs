/// Why a translation could not be produced.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TranslationError {
    /// No translator handles this pair of languages.
    UnsupportedPair,
    TooLong,
    /// The offline package was not downloaded.
    ModelMissing,
    /// The app came without the offline engine, as in a system that has none yet.
    EngineMissing,
    /// The offline translator handles the pair but could not translate the text.
    EngineFailed,
    /// The online service refused the app for now.
    Blocked,
    /// The online service answered something that is not a translation.
    BadAnswer,
    /// Another translator was chosen before the answer came.
    Outdated,
    /// The online service could not be reached or did not answer in time.
    Unavailable,
}

impl TranslationError {
    /// Stable code the interface translates. Never rename one.
    pub const fn code(self) -> &'static str {
        match self {
            Self::UnsupportedPair => "translation_unsupported_pair",
            Self::TooLong => "translation_too_long",
            Self::ModelMissing => "translation_model_missing",
            Self::EngineMissing => "translation_engine_missing",
            Self::EngineFailed => "translation_failed",
            Self::BadAnswer => "translator_failed",
            Self::Outdated => "translation_outdated",
            Self::Blocked => "translator_blocked",
            Self::Unavailable => "translator_unavailable",
        }
    }
}
