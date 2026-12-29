-- readyomu.db, version 16: what the AI changed in the notes and highlights (T66), so
-- that the user can undo it. Published migrations are never edited. The limits are in
-- Rust. Nothing here goes to the AI.
CREATE TABLE ai_edits (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,  -- never used again: a late click
                                                   --   cannot undo another edit
  note_id      TEXT REFERENCES notes(id) ON DELETE CASCADE,
  highlight_id TEXT REFERENCES highlights(id) ON DELETE CASCADE,
  text_changed INTEGER NOT NULL,             -- 0: the texts below say nothing
  old_text     TEXT,                         -- NULL: the highlight had no note
  new_text     TEXT,
  old_color    TEXT,                         -- NULL, both: the color did not change
  new_color    TEXT,
  created_at   INTEGER NOT NULL,             -- UTC milliseconds
  CHECK ((note_id IS NULL) <> (highlight_id IS NULL))
);
CREATE INDEX ai_edits_by_note ON ai_edits(note_id, id);
CREATE INDEX ai_edits_by_highlight ON ai_edits(highlight_id, id);
