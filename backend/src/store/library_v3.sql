-- readyomu.db, version 3: reading time. Published migrations are never edited.
-- One row per book and local day. No reference to books: deleting a book must
-- not delete the days the user read.
CREATE TABLE reading_days (
  day        INTEGER NOT NULL,               -- local day, counted from 1970-01-01
  book_id    TEXT NOT NULL,
  seconds    INTEGER NOT NULL,
  pages      REAL NOT NULL DEFAULT 0,
  advance    REAL NOT NULL DEFAULT 0,        -- part of the book read that day, 0 to 1
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (day, book_id)
) WITHOUT ROWID;
CREATE INDEX reading_days_by_book ON reading_days(book_id);

-- Progress when the reading was last counted; NULL until the first time.
ALTER TABLE positions ADD COLUMN counted_progress REAL;
