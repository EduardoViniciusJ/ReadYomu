//! ReadYomu rules and state. Pure: no Tauri, no disk IO, no network.

mod ai;
mod annotation;
mod book;
mod book_link;
mod book_parts;
mod canvas;
mod citation;
mod color;
mod color_name;
mod comfort;
mod error;
mod format;
mod interface;
mod invisible;
mod language;
mod memory;
mod notebook;
mod ocr;
mod pages;
mod passage;
mod passages;
mod pdf_view;
mod reading;
mod search;
mod speech;
mod state;
pub mod stats;
mod terminal;
mod translation;
mod vocabulary;

pub use ai::talk;
pub use ai::{
    AiAction, AiAgent, AiPaths, AiSettings, CLAUDE_CONFIG_FILE, CLAUDE_GUIDE, CLAUDE_GUIDE_FILE,
    Chat, ClaudeServer, Conversation, DEFAULT_QUIZ_QUESTIONS, GUIDE_FILE, MAX_PROGRAM_PATH,
    MAX_QUIZ_QUESTIONS, MCP_SERVER, MEMORY_TOOLS, McpConfig, McpPaths, OPENCODE_CONFIG_FILE,
    OpencodeServer, ProgramRef, READ_TOOLS, SKILL_FILE, SKILL_POLICY_FILE, SKILLS_DIR, Shell,
    StudyRequest, StudySkill, WRITE_TOOLS, ask_line, assistant_guide, chat_line,
    check_program_name, check_program_path, login_line, mcp_config, quote, skill_file,
    skill_policy, start_line, study_prompt,
};
pub use annotation::{
    HighlightAnchor, HighlightColor, MAX_CONTEXT_UNITS, MAX_HIGHLIGHT_PAGES, MAX_NOTE_UNITS,
    MAX_QUOTE_UNITS, NoteAnchor, NoteSource, PagePart, Rect, check_note, check_quote, is_space,
    same_text,
};
pub use book::{BookFormat, BookStatus, Location, sort_key};
pub use book_link::{BOOK_LINK_SCHEME, BookLink, LinkTarget};
pub use book_parts::{
    Chapter, PDF_PAGE_END, PDF_PAGES_PER_CHAPTER, chapter_of, chapters, context_line,
    read_fraction, slice_units,
};
pub use canvas::{
    CanvasColor, CanvasImage, CanvasNodeKind, CanvasRect, CanvasShape, MAX_AI_ARROWS,
    MAX_AI_CARD_UNITS, MAX_AI_CARDS, MAX_CANVAS_CHANGES, MAX_CANVAS_IMAGE_BYTES,
    MAX_CANVAS_IMAGE_PIXELS, MAX_CANVAS_IMAGES, MAX_CANVAS_LABEL_UNITS, MAX_CARD_UNITS,
    MAX_CHANGED_POINTS, MAX_STROKE_POINTS, StrokeShape, StrokeTool, arrange, card_size,
    check_ai_arrows, check_ai_card, check_ai_cards, check_canvas_changes, check_canvas_images,
    check_canvas_label, check_changed_points, check_drawn_at, free_spot,
};
pub use citation::{
    Author, BookCitation, BookCitationInput, Citation, CitationStyle, Locator,
    MAX_CITATION_AUTHORS, MAX_CITATION_FIELD_UNITS, MAX_PAGE_LABEL_UNITS, Passage, Styled, cite,
};
pub use color::Color;
pub use color_name::{MAX_COLOR_NAME_UNITS, check_color_name};
pub use comfort::{
    ComfortSettings, ComfortSettingsInput, MAX_REST_MINUTES, MAX_RULER_HEIGHT, MAX_WARM_INTENSITY,
    MIN_REST_MINUTES, MIN_RULER_HEIGHT, MIN_WARM_INTENSITY, MINUTES_PER_DAY, WarmMode,
};
pub use error::DomainError;
pub use format::{
    BookMetadata, Cover, ExtractedBook, FormatError, FormatReader, ImageKind, TextSegment, TocItem,
    pick_reader,
};
pub use interface::{PreferencesSection, TerminalFontSize, UiScale};
pub use language::book_language;
pub use memory::{
    MAX_BOOK_MEMORIES, MAX_MEMORY_UNITS, MAX_PENDING_MEMORIES, MAX_USER_MEMORIES, check_memory,
};
pub use notebook::{MAX_NOTEBOOK_UNITS, check_notebook};
pub use ocr::{
    GrayImage, MAX_OCR_PAGE_CHARS, OcrEngine, OcrError, OcrPage, OcrReading, OcrWord, PlacedWord,
    ScanFile, ScanPages, Scans, ocr_language, placed, read_page, stand_in_language,
};
pub use pages::{PageMark, page_at};
pub use passage::{MAX_PASSAGE_CHARS, PassageQuery, PassageSearch, TextSpan, same_letters};
pub use passages::{
    MAX_PASSAGES, PassageStep, ReadPassage, ReadSession, SESSION_GAP_MS, follow, last_session,
    surplus,
};
pub use pdf_view::{ContentAreas, PageTurn, PdfView};
pub use reading::{
    Arrival, Columns, PageTheme, Progress, ReadingFont, ReadingSettings, ReadingSettingsInput,
    Visible, reached,
};
pub use search::{
    BLOCK_CHARS, Block, BookSearch, MAX_QUERY_CHARS, OVERLAP_CHARS, PAGE_SIZE, SearchCursor,
    SearchHit, SearchPage, SearchQuery, Snippet, blocks,
};
pub use speech::{
    MAX_SPEECH_RATE, MAX_SPEECH_VOICES, MAX_VOICE_BYTES, MIN_SPEECH_RATE, SpeechSettings,
    SpeechSettingsInput,
};
pub use state::{AppSnapshot, AppState, UiLanguage, UiTheme};
pub use terminal::{MAX_TERMINAL_INPUT, TerminalSize, terminal_input};
pub use translation::{
    MAX_TRANSLATION_CHARS, TranslationSettings, TranslatorId, check_book_language,
    check_language_tag, check_translation_text,
};
pub use vocabulary::{
    Card, MAX_SENTENCE_UNITS, MAX_TRANSLATION_UNITS, MAX_WORD_UNITS, anki_file, check_sentence,
    check_translation, check_word, word_key,
};

/// Bundle identifier. It names the user's data folder, so it must never change.
pub const APP_IDENTIFIER: &str = "com.readyomu.desktop";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifier_is_reverse_domain_and_stable() {
        assert_eq!(APP_IDENTIFIER, "com.readyomu.desktop");
    }

    #[test]
    fn identifier_does_not_end_with_app() {
        // macOS treats a trailing `.app` as the bundle extension.
        assert!(!APP_IDENTIFIER.ends_with(".app"));
    }
}
