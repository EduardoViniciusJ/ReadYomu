-- readyomu.db, version 15: what the user read in each session (T37), as places of the
-- book and never its text. Published migrations are never edited. The limits are in Rust.
CREATE TABLE reading_passages (
  id            INTEGER PRIMARY KEY,         -- grows: the newest is the largest
  book_id       TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  start_segment INTEGER NOT NULL,
  start_offset  INTEGER NOT NULL,
  end_segment   INTEGER NOT NULL,
  end_offset    INTEGER NOT NULL,
  advanced      INTEGER NOT NULL,            -- 0: only the first screen was seen
  look_segment  INTEGER,                     -- where that screen ends; null after it
  look_offset   INTEGER,
  started_at    INTEGER NOT NULL,            -- UTC milliseconds
  ended_at      INTEGER NOT NULL
);
CREATE INDEX reading_passages_by_book ON reading_passages(book_id, id);
