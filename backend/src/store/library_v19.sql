-- readyomu.db: what a reference needs of a book, as the user filled it. One row a book,
-- gone with it. Published migrations are never edited. The limits are in Rust.
CREATE TABLE book_citation (
  book_id    TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  data       TEXT NOT NULL,                  -- JSON of the domain `BookCitation`
  updated_at INTEGER NOT NULL                -- UTC milliseconds
);
