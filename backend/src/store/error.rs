use std::io;

use rusqlite::{Error as SqlError, ErrorCode, ffi};

#[derive(Debug)]
pub enum StoreError {
    /// The database was written by a newer version of the app.
    TooNew,
    MigrationFailed,
    NotFound,
    CollectionNameTaken,
    /// The book already has `MAX_AI_CHATS` tabs.
    AiChatLimit,
    InvalidValue,
    /// The canvas of the book has no free place for a card.
    CanvasFull,
    /// The AI has as many cards on the canvas as it may.
    AiCardsFull,
    /// The AI drew as many arrows as it may.
    AiArrowsFull,
    /// The memory of the book holds no more items.
    BookMemoryFull,
    /// The memory about the user holds no more accepted items.
    UserMemoryFull,
    /// Too many items about the user wait for an answer.
    UserMemoryPending,
    /// The user turned off the memory about them.
    UserMemoryOff,
    /// It holds no more pictures.
    CanvasImagesFull,
    /// The edit to undo is not the last one of the AI there.
    AiEditOutdated,
    /// Undoing would lose what the user changed after the AI, and they did not say yes.
    AiEditChanged,
    Sql(SqlError),
    Io(io::Error),
}

impl StoreError {
    /// Stable code the interface translates. The details stay in Rust.
    pub const fn code(&self) -> &'static str {
        match self {
            Self::TooNew => "database_too_new",
            Self::MigrationFailed => "database_migration_failed",
            Self::NotFound => "not_found",
            Self::CollectionNameTaken => "collection_name_taken",
            Self::AiChatLimit => "ai_chat_limit",
            Self::InvalidValue => "invalid_value",
            Self::CanvasFull => "canvas_full",
            Self::AiCardsFull => "ai_cards_full",
            Self::AiArrowsFull => "ai_arrows_full",
            Self::BookMemoryFull => "book_memory_full",
            Self::UserMemoryFull => "user_memory_full",
            Self::UserMemoryPending => "user_memory_pending",
            Self::UserMemoryOff => "user_memory_off",
            Self::CanvasImagesFull => "canvas_images_full",
            Self::AiEditOutdated => "ai_edit_outdated",
            Self::AiEditChanged => "ai_edit_changed",
            Self::Sql(_) | Self::Io(_) => "database_error",
        }
    }

    /// The file itself is broken, as opposed to busy or out of reach.
    pub(super) fn is_damaged_file(&self) -> bool {
        matches!(
            self,
            Self::Sql(SqlError::SqliteFailure(error, _))
                if matches!(error.code, ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt)
        )
    }
}

impl From<SqlError> for StoreError {
    fn from(error: SqlError) -> Self {
        match &error {
            SqlError::QueryReturnedNoRows => Self::NotFound,
            // The row points to a book or collection that does not exist.
            SqlError::SqliteFailure(failure, _)
                if failure.extended_code.get() == ffi::SQLITE_CONSTRAINT_FOREIGNKEY =>
            {
                Self::NotFound
            }
            _ => Self::Sql(error),
        }
    }
}

impl From<io::Error> for StoreError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}
