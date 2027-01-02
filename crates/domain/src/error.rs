/// Why the domain refused an action.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DomainError {
    UnsupportedLanguage,
    UnsupportedTheme,
    InvalidUiScale,
    InvalidTerminalFontSize,
    UnknownSettingsSection,
    RevisionExhausted,
    EmptyQuery,
    QueryTooLong,
    InvalidCursor,
    InvalidAnchor,
    InvalidQuote,
    InvalidColor,
    /// It has characters the user would not see.
    InvalidColorName,
    ColorNameTooLong,
    EmptyNote,
    NoteTooLong,
    NotebookTooLong,
    /// Nothing says what to highlight.
    EmptyPassage,
    PassageTooLong,
    /// Of the memory of the AI.
    EmptyMemory,
    MemoryTooLong,
    /// It has characters the user would not see.
    InvalidMemory,
    /// The chapter or the number of questions of a quiz.
    InvalidQuiz,
    /// The AI has as many cards on the board as it may.
    AiCardsFull,
    /// The AI drew as many arrows as it may.
    AiArrowsFull,
    /// Of a card, a group or an arrow.
    CanvasTextTooLong,
    /// A card the AI wrote has no text.
    EmptyCard,
    /// Not a PNG, a JPEG or a WebP, or one whose size cannot be read.
    InvalidImage,
    /// In bytes or in pixels.
    ImageTooLarge,
    /// The board of the book holds no more pictures.
    CanvasImagesFull,
    InvalidReadingSettings,
    /// Pages turned or cut in a way the book cannot show.
    InvalidPdfView,
    /// The text of the book would leave the computer, and the user was not told yet.
    OnlineNoticeNeeded,
    /// No text to translate.
    EmptyTranslationText,
    TranslationTextTooLong,
    /// Not the tag of a language.
    InvalidLanguageTag,
    /// A number out of its limits.
    InvalidValue,
    InvalidDailyGoal,
    InvalidSpeechSettings,
    InvalidComfortSettings,
    /// No AI program has this name.
    UnsupportedAiAgent,
    /// Not a path to a program the user can pick.
    InvalidProgramPath,
    /// Nothing to send to the AI.
    EmptyPrompt,
    PromptTooLong,
    /// The AI is still answering.
    AiTalkBusy,
    /// The program works only in the terminal, not in a chat.
    AiOnlyInTerminal,
    /// The AI does not wait for this answer, or no longer does.
    UnknownAiRequest,
    /// A path the terminal line cannot carry.
    UnsupportedPath,
    /// A field of a reference, a page or a quote out of its limits.
    InvalidCitation,
    /// The style asks for something about the book that nobody said.
    IncompleteCitation,
    /// Not a word to study: nothing but punctuation or numbers.
    InvalidWord,
    WordTooLong,
    WordSentenceTooLong,
    WordTranslationTooLong,
}

impl std::fmt::Display for DomainError {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(self.code())
    }
}

impl DomainError {
    /// Stable code the interface translates. Never rename one.
    pub const fn code(self) -> &'static str {
        match self {
            Self::UnsupportedLanguage => "unsupported_language",
            Self::UnsupportedTheme => "unsupported_theme",
            Self::InvalidUiScale => "invalid_ui_scale",
            Self::InvalidTerminalFontSize => "invalid_terminal_font_size",
            Self::UnknownSettingsSection => "unknown_settings_section",
            Self::RevisionExhausted => "revision_exhausted",
            Self::EmptyQuery => "search_query_empty",
            Self::QueryTooLong => "search_query_too_long",
            Self::InvalidCursor => "invalid_cursor",
            Self::InvalidAnchor => "invalid_anchor",
            Self::InvalidQuote => "invalid_quote",
            Self::InvalidColor => "invalid_color",
            Self::InvalidColorName => "invalid_color_name",
            Self::ColorNameTooLong => "color_name_too_long",
            Self::EmptyNote => "note_empty",
            Self::NoteTooLong => "note_too_long",
            Self::NotebookTooLong => "notebook_too_long",
            Self::EmptyPassage => "nothing_to_highlight",
            Self::PassageTooLong => "passage_too_long",
            Self::EmptyMemory => "memory_empty",
            Self::MemoryTooLong => "memory_too_long",
            Self::InvalidMemory => "memory_invalid_text",
            Self::InvalidQuiz => "quiz_invalid",
            Self::AiCardsFull => "ai_cards_full",
            Self::AiArrowsFull => "ai_arrows_full",
            Self::CanvasTextTooLong => "canvas_text_too_long",
            Self::EmptyCard => "card_empty",
            Self::InvalidImage => "invalid_image",
            Self::ImageTooLarge => "image_too_large",
            Self::CanvasImagesFull => "canvas_images_full",
            Self::InvalidReadingSettings => "invalid_reading_settings",
            Self::InvalidPdfView => "invalid_pdf_view",
            Self::OnlineNoticeNeeded => "online_notice_needed",
            Self::EmptyTranslationText => "translation_text_empty",
            Self::TranslationTextTooLong => "translation_too_long",
            Self::InvalidLanguageTag => "translation_invalid_language",
            Self::InvalidValue => "invalid_value",
            Self::InvalidDailyGoal => "invalid_daily_goal",
            Self::InvalidSpeechSettings => "invalid_speech_settings",
            Self::InvalidComfortSettings => "invalid_comfort_settings",
            Self::UnsupportedAiAgent => "unsupported_ai_agent",
            Self::InvalidProgramPath => "invalid_program_path",
            Self::EmptyPrompt => "ai_prompt_empty",
            Self::PromptTooLong => "ai_prompt_too_long",
            Self::AiTalkBusy => "ai_talk_busy",
            Self::AiOnlyInTerminal => "ai_only_in_terminal",
            Self::UnknownAiRequest => "ai_request_not_found",
            Self::UnsupportedPath => "unsupported_path",
            Self::InvalidCitation => "invalid_citation",
            Self::IncompleteCitation => "incomplete_citation",
            Self::InvalidWord => "invalid_word",
            Self::WordTooLong => "word_too_long",
            Self::WordSentenceTooLong => "word_sentence_too_long",
            Self::WordTranslationTooLong => "word_translation_too_long",
        }
    }
}
