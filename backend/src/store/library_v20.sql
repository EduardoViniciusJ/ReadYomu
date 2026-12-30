-- readyomu.db, version 20: the words the user saved to study (T26, T30). Published
-- migrations are never edited. The limits are in Rust.
CREATE TABLE vocab (
  id          TEXT PRIMARY KEY,
  word        TEXT NOT NULL,
  word_key    TEXT NOT NULL,              -- what tells two words apart
  language    TEXT NOT NULL,              -- of the book; empty when not known
  translation TEXT NOT NULL,              -- empty when there is none
  to_language TEXT NOT NULL,
  sentence    TEXT NOT NULL,
  -- A book removed for good leaves its words: the list is the user's study.
  book_id     TEXT REFERENCES books(id) ON DELETE SET NULL,
  book_title  TEXT NOT NULL,
  segment     INTEGER NOT NULL,
  offset      INTEGER NOT NULL,
  anchor      TEXT NOT NULL,              -- JSON of the domain `NoteAnchor`
  learned_at  INTEGER,                    -- UTC milliseconds, as the ones below
  exported_at INTEGER,                    -- `updated_at` of what was last exported
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,           -- of the texts, not of `learned_at`
  UNIQUE (language, word_key)
);
CREATE INDEX vocab_book ON vocab(book_id);
