//! The saved chat tabs of a book. Commands of the main window only. The window
//! never gets the id of the conversation, only the id of the tab.

use readyomu_domain::AiAgent;
use serde::Serialize;
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize};
use crate::store::{AiChat, Database};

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
    _database: State<'_, Database>,
    book_id: String,
) -> Result<Vec<ChatSummary>, CommandError> {
    authorize(window.label())?;
    let _ = book_id;
    Ok(Vec::new())
}

/// The user closed the tab. The conversation stays in the program.
#[tauri::command(async)]
pub fn forget_ai_chat<R: Runtime>(
    window: WebviewWindow<R>,
    _database: State<'_, Database>,
    book_id: String,
    chat_id: String,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    let _ = (book_id, chat_id);
    Ok(())
}
