-- content.db: text extracted from the books, which can always be rebuilt.
-- Bump VERSION in content.rs when this file changes.
CREATE TABLE book_content (
  book_id           TEXT PRIMARY KEY,
  extractor_version INTEGER NOT NULL         -- extractor that produced the text
);

CREATE TABLE book_segments (
  book_id   TEXT NOT NULL REFERENCES book_content(book_id) ON DELETE CASCADE,
  segment   INTEGER NOT NULL,                -- 0, 1, 2...
  href      TEXT,                            -- internal file, EPUB only
  text      TEXT NOT NULL,
  needs_ocr INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (book_id, segment)
);

CREATE TABLE book_toc (
  book_id  TEXT NOT NULL REFERENCES book_content(book_id) ON DELETE CASCADE,
  ord      INTEGER NOT NULL,
  depth    INTEGER NOT NULL,                 -- level in the tree
  title    TEXT NOT NULL,
  segment  INTEGER NOT NULL,
  fragment TEXT,                             -- anchor inside the chapter, EPUB only
  PRIMARY KEY (book_id, ord)
);
