//! Undoes the edits of the AI, the last one first.

use rusqlite::{Connection, OptionalExtension};

use super::ai_edits::{self, AiEdit, Owner};
use super::{Library, StoreError, highlights, notes};

impl Library {
    /// Gives a note the text it had before `edit_id`, which must be the last edit. If the
    /// user changed it since, only when `confirmed`.
    pub fn undo_note_edit(
        &self,
        id: &str,
        edit_id: i64,
        confirmed: bool,
    ) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let note = notes::find(&tx, id)?;
        let edit = take_last(&tx, Owner::Note, id, edit_id)?;
        if !confirmed && edit.changed_since(Some(&note.body), None) {
            return Err(StoreError::AiEditChanged);
        }
        if let Some(body) = edit.text.and_then(|text| text.old) {
            notes::set_body(&tx, id, &body)?;
        }
        Ok(tx.commit()?)
    }

    /// The same for a highlight: only what that edit changed goes back.
    pub fn undo_highlight_edit(
        &self,
        id: &str,
        edit_id: i64,
        confirmed: bool,
    ) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let now = highlights::find(&tx, id)?;
        let edit = take_last(&tx, Owner::Highlight, id, edit_id)?;
        if !confirmed && edit.changed_since(now.note.as_deref(), Some(now.color)) {
            return Err(StoreError::AiEditChanged);
        }
        let color = edit.color.map(|color| color.old);
        let note = edit.text.as_ref().map(|text| text.old.as_deref());
        highlights::change(&tx, id, color, note)?;
        Ok(tx.commit()?)
    }
}

/// Takes the last edit out of the history; it stays there if the transaction does not go
/// through. It must be the one on the screen: the AI may
/// have made another since, or this one may already be undone.
fn take_last(
    conn: &Connection,
    owner: Owner,
    id: &str,
    edit_id: i64,
) -> Result<AiEdit, StoreError> {
    let column = owner.column();
    let last = format!("SELECT * FROM ai_edits WHERE {column} = ?1 ORDER BY id DESC LIMIT 1");
    let last = conn.query_row(&last, [id], ai_edits::read).optional()?;
    let edit = last
        .filter(|edit| edit.id == edit_id)
        .ok_or(StoreError::AiEditOutdated)?;
    conn.execute("DELETE FROM ai_edits WHERE id = ?1", [edit_id])?;
    Ok(edit)
}
