//! The chat tabs of a book: which AI program each has and the id of its
//! conversation there. Never the conversation itself.

use readyomu_domain::{AiAgent, Conversation};
use rusqlite::{Connection, Row, params};

use super::{Library, StoreError, found, new_id, now, read_tag};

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
        book_id: &str,
        conversation: &Conversation,
    ) -> Result<AiChat, StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let chats = chats_of(&tx, book_id)?;
        if chats.len() >= MAX_AI_CHATS {
            return Err(StoreError::AiChatLimit);
        }
        let chat = AiChat {
            id: new_id(),
            agent: conversation.agent(),
            number: free_number(&chats, conversation.agent()),
            conversation: conversation.clone(),
        };
        tx.execute(
            "INSERT INTO ai_chats (id, book_id, agent, number, conversation, created_at,
                updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            params![
                chat.id,
                book_id,
                chat.agent.tag(),
                chat.number,
                conversation.id(),
                now()
            ],
        )?;
        tx.commit()?;
        Ok(chat)
    }

    /// The tabs of a book, in the order they were opened.
    pub fn ai_chats(&self, book_id: &str) -> Result<Vec<AiChat>, StoreError> {
        chats_of(&self.conn(), book_id)
    }

    /// Not found if the tab is of another book.
    pub fn ai_chat(&self, book_id: &str, id: &str) -> Result<AiChat, StoreError> {
        let sql = "SELECT * FROM ai_chats WHERE book_id = ?1 AND id = ?2";
        Ok(self.conn().query_row(sql, [book_id, id], read)?)
    }

    /// The program no longer has the conversation of the tab: this one takes its
    /// place, in the same program.
    pub fn move_ai_chat(
        &self,
        book_id: &str,
        id: &str,
        conversation: &Conversation,
    ) -> Result<AiChat, StoreError> {
        let sql = "UPDATE ai_chats SET conversation = ?3, updated_at = ?4
             WHERE book_id = ?1 AND id = ?2 AND agent = ?5";
        let agent = conversation.agent().tag();
        let values = params![book_id, id, conversation.id(), now(), agent];
        found(self.conn().execute(sql, values)?)?;
        self.ai_chat(book_id, id)
    }

    /// The conversation stays in the program.
    pub fn forget_ai_chat(&self, book_id: &str, id: &str) -> Result<(), StoreError> {
        let sql = "DELETE FROM ai_chats WHERE book_id = ?1 AND id = ?2";
        found(self.conn().execute(sql, [book_id, id])?)
    }
}

fn chats_of(conn: &Connection, book_id: &str) -> Result<Vec<AiChat>, StoreError> {
    let sql = "SELECT * FROM ai_chats WHERE book_id = ?1 ORDER BY created_at, id";
    let mut statement = conn.prepare(sql)?;
    let chats = statement.query_map([book_id], read)?;
    Ok(chats.collect::<Result<_, _>>()?)
}

fn free_number(chats: &[AiChat], agent: AiAgent) -> u32 {
    let taken = |number| {
        chats
            .iter()
            .any(|chat| chat.agent == agent && chat.number == number)
    };
    (1..).find(|number| !taken(*number)).unwrap_or(1)
}

/// The id is checked again: it goes in a line typed in the terminal.
fn read(row: &Row) -> rusqlite::Result<AiChat> {
    let agent = read_tag(row, "agent", |tag| AiAgent::from_tag(tag).ok())?;
    let id: String = row.get("conversation")?;
    let conversation = Conversation::new(agent, &id).map_err(|_| {
        rusqlite::Error::InvalidColumnType(0, "conversation".into(), rusqlite::types::Type::Text)
    })?;
    Ok(AiChat {
        id: row.get("id")?,
        agent,
        number: row.get("number")?,
        conversation,
    })
}
