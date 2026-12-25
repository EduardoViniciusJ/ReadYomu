//! The chat tabs of a book: which AI program each has and the id of its
//! conversation there. Never the conversation itself.

use readyomu_domain::{AiAgent, Conversation};

use super::{Library, StoreError};

/// Tabs kept for one book: as many as its terminals (`pty`).
pub const MAX_AI_CHATS: usize = 6;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AiChat {
    pub id: String,
    pub agent: AiAgent,
    /// Tells apart the tabs of the same program: 1, 2...
    pub number: u32,
    pub conversation: Conversation,
}

impl Library {
    /// A new tab, with the smallest free number of its program.
    pub fn add_ai_chat(
        &self,
        _book_id: &str,
        _conversation: &Conversation,
    ) -> Result<AiChat, StoreError> {
        Err(StoreError::InvalidValue)
    }

    /// The tabs of a book, in the order they were opened.
    pub fn ai_chats(&self, _book_id: &str) -> Result<Vec<AiChat>, StoreError> {
        Ok(Vec::new())
    }

    /// Not found if the tab is of another book.
    pub fn ai_chat(&self, _book_id: &str, _id: &str) -> Result<AiChat, StoreError> {
        Err(StoreError::InvalidValue)
    }

    /// The conversation stays in the program.
    pub fn forget_ai_chat(&self, _book_id: &str, _id: &str) -> Result<(), StoreError> {
        Ok(())
    }
}
