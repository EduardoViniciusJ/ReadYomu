//! What was said in the chats of the AI panel. Only on this computer; closing the tab
//! or removing the book with its notes deletes it.

use readyomu_domain::talk::{Message, Speaker};
use rusqlite::{Row, params};

use super::{Library, StoreError, found, now, read_json, read_tag, to_json};

impl Library {
    /// The messages of a chat, in order.
    pub fn ai_messages(&self, chat_id: &str) -> Result<Vec<Message>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT * FROM ai_messages WHERE chat_id = ?1 ORDER BY number";
        let mut statement = conn.prepare(sql)?;
        let messages = statement.query_map([chat_id], read)?;
        Ok(messages.collect::<Result<_, _>>()?)
    }

    /// The program of the chat remembers only from the message with this number on.
    pub fn ai_remembers_from(&self, chat_id: &str) -> Result<Option<u32>, StoreError> {
        let sql = "SELECT remembers_from FROM ai_chats WHERE id = ?1";
        Ok(self.conn().query_row(sql, [chat_id], |row| row.get(0))?)
    }

    pub fn set_ai_remembers_from(
        &self,
        chat_id: &str,
        number: Option<u32>,
    ) -> Result<(), StoreError> {
        let sql = "UPDATE ai_chats SET remembers_from = ?2 WHERE id = ?1";
        found(self.conn().execute(sql, params![chat_id, number])?)
    }

    /// New, or in the place of the one with the same number. Not found when the tab was
    /// closed.
    pub fn save_ai_message(&self, chat_id: &str, message: &Message) -> Result<(), StoreError> {
        let sql = "INSERT INTO ai_messages (chat_id, number, speaker, parts, state, created_at,
                updated_at)
             SELECT id, ?2, ?3, ?4, ?5, ?6, ?6 FROM ai_chats WHERE id = ?1
             ON CONFLICT (chat_id, number) DO UPDATE SET parts = excluded.parts,
                state = excluded.state, updated_at = excluded.updated_at";
        let values = params![
            chat_id,
            message.number,
            message.speaker.tag(),
            to_json(&message.parts)?,
            to_json(&message.state)?,
            now(),
        ];
        found(self.conn().execute(sql, values)?)
    }
}

fn read(row: &Row) -> rusqlite::Result<Message> {
    Ok(Message {
        number: row.get("number")?,
        speaker: read_tag(row, "speaker", Speaker::from_tag)?,
        parts: read_json(row, "parts")?,
        state: read_json(row, "state")?,
    })
}
