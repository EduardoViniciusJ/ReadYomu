-- search.db: where to look for a query in the whole library. It can always be
-- rebuilt from content.db. Bump VERSION in search_index.rs when this file or the
-- way the text is folded changes.
CREATE TABLE indexed_books (
  id                INTEGER PRIMARY KEY,
  book_id           TEXT NOT NULL UNIQUE,
  extractor_version INTEGER NOT NULL         -- of the text that was indexed
);

CREATE TABLE blocks (
  id        INTEGER PRIMARY KEY,             -- rowid in blocks_fts
  book      INTEGER NOT NULL REFERENCES indexed_books(id) ON DELETE CASCADE,
  segment   INTEGER NOT NULL,
  from_byte INTEGER NOT NULL,                -- in the text of the segment
  to_byte   INTEGER NOT NULL
);
CREATE INDEX blocks_by_book ON blocks(book);

-- Only which blocks have each trigram: no text and no positions. The text comes
-- already folded, hence `case_sensitive`.
CREATE VIRTUAL TABLE blocks_fts USING fts5(
  text, content = '', contentless_delete = 1, detail = none,
  tokenize = 'trigram case_sensitive 1'
);
