//! What the AI changed in the notes and highlights, as the interface shows and undoes it.

use readyomu_domain::HighlightColor;
use serde::Serialize;

use crate::annotations::{
    self, HighlightView, NoteView, highlight_view, highlighted_book, note_view, noted_book,
};
use crate::store::{AiEdit, Store};

/// The last edit of the AI in a note or a highlight: the one that can be undone.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiEditView {
    id: i64,
    /// The user changed the same thing after: undoing loses that.
    changed_since: bool,
    /// What comes back. Not there if the edit left the text as it was; `None` inside
    /// when the highlight had no note.
    #[serde(skip_serializing_if = "Option::is_none")]
    old_text: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    old_color: Option<&'static str>,
}

impl AiEditView {
    pub fn of_note(edit: AiEdit, body: &str) -> Self {
        Self::new(edit, Some(body), None)
    }

    pub fn of_highlight(edit: AiEdit, color: HighlightColor, note: Option<&str>) -> Self {
        Self::new(edit, note, Some(color))
    }

    /// `text` and `color` are the ones there now.
    fn new(edit: AiEdit, text: Option<&str>, color: Option<HighlightColor>) -> Self {
        Self {
            id: edit.id,
            changed_since: edit.changed_since(text, color),
            old_text: edit.text.map(|change| change.old),
            old_color: edit.color.map(|change| change.old.tag()),
        }
    }
}

/// Undoes `edit_id`, which must be the last edit of the AI there, and gives the note as
/// it is now. If the user changed it since, only when `confirmed`.
pub fn undo_note(
    store: &Store,
    id: &str,
    edit_id: i64,
    confirmed: bool,
) -> annotations::Result<NoteView> {
    let book = noted_book(store, id)?;
    let undone = store.library.undo_note_edit(id, edit_id, confirmed);
    undone.map_err(|error| error.code())?;
    note_view(store, &book, id)
}

/// The same for a highlight.
pub fn undo_highlight(
    store: &Store,
    id: &str,
    edit_id: i64,
    confirmed: bool,
) -> annotations::Result<HighlightView> {
    let book = highlighted_book(store, id)?;
    let undone = store.library.undo_highlight_edit(id, edit_id, confirmed);
    undone.map_err(|error| error.code())?;
    highlight_view(store, &book, id)
}
