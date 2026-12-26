//! The saved chat tabs of a book. Commands of the main window only. The window
//! never gets the id of the conversation, only the id of the tab.

use readyomu_domain::AiAgent;
use serde::Serialize;
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::library;
use crate::store::{AiChat, Database, StoreError};

/// The tab is not one of this book.
pub(super) const AI_CHAT_NOT_FOUND: &str = "ai_chat_not_found";

/// What the window knows of a saved tab.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSummary {
    pub id: String,
    pub agent: AiAgent,
    pub number: u32,
}

impl From<AiChat> for ChatSummary {
    fn from(chat: AiChat) -> Self {
        Self {
            id: chat.id,
            agent: chat.agent,
            number: chat.number,
        }
    }
}

/// The tabs of the book, in the order they were opened.
#[tauri::command(async)]
pub fn list_ai_chats<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Vec<ChatSummary>, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    let book = library::find(store, &book_id)?;
    let chats = store.library.ai_chats(&book.id).map_err(|e| e.code())?;
    Ok(chats.into_iter().map(ChatSummary::from).collect())
}

/// The user closed the tab. The conversation stays in the program.
#[tauri::command(async)]
pub fn forget_ai_chat<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    chat_id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    let book = library::find(store, &book_id)?;
    let forgotten = store.library.forget_ai_chat(&book.id, &chat_id);
    Ok(forgotten.map_err(chat_error)?)
}

pub(super) fn chat_error(error: StoreError) -> &'static str {
    match error {
        StoreError::NotFound => AI_CHAT_NOT_FOUND,
        other => other.code(),
    }
}
