-- readyomu.db: where the second side of the split screen is, one per book. Published
-- migrations are never edited. It is only for looking things up: what counts as reading is
-- in `positions`. It goes with the book.
CREATE TABLE side_places (
  book_id    TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  segment    INTEGER NOT NULL,
  offset     INTEGER NOT NULL,
  x          INTEGER,                        -- PDF only, from 0 to 1000; NULL in a whole, upright page
  cfi        TEXT,                           -- EPUB and TXT only: the exact place to reopen
  progress   REAL NOT NULL,                  -- from 0 to 1
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
