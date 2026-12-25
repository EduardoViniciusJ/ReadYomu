-- readyomu.db, version 7: one free text per book, the notebook. Published migrations
-- are never edited. It goes with the book (see `notes` in version 2): a book removed
-- keeping its notes keeps it too.
CREATE TABLE notebooks (
  book_id    TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
