-- readyomu.db, version 1: the data of the user. Published migrations are never edited.
-- Dates are UTC milliseconds. No CHECK on format and status: Rust validates them.
CREATE TABLE books (
  id             TEXT PRIMARY KEY,           -- UUID v7
  file_hash      TEXT NOT NULL UNIQUE,       -- SHA-256 of the original file
  format         TEXT NOT NULL,              -- epub, pdf, txt
  title          TEXT NOT NULL,
  title_sort     TEXT NOT NULL,              -- lowercase, no accents
  author         TEXT,
  author_sort    TEXT,
  language       TEXT,
  page_count     INTEGER,                    -- PDF only
  has_cover      INTEGER NOT NULL DEFAULT 0,
  needs_ocr      INTEGER NOT NULL DEFAULT 0, -- some page has no text
  status         TEXT NOT NULL DEFAULT 'unread', -- unread, reading, finished
  last_opened_at INTEGER,
  removed_at     INTEGER,                    -- removed, annotations kept
  created_at     INTEGER NOT NULL,           -- import date
  updated_at     INTEGER NOT NULL
);

CREATE TABLE positions (
  book_id     TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  segment     INTEGER NOT NULL,              -- where the reading stopped
  offset      INTEGER NOT NULL,
  cfi         TEXT,                          -- EPUB only
  progress    REAL NOT NULL DEFAULT 0,       -- 0 to 1
  max_segment INTEGER NOT NULL DEFAULT 0,    -- how far the user read (no spoilers)
  max_offset  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE bookmarks (
  id         TEXT PRIMARY KEY,
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  segment    INTEGER NOT NULL,
  offset     INTEGER NOT NULL,
  cfi        TEXT,
  quote      TEXT NOT NULL DEFAULT '',       -- start of the marked text
  label      TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX bookmarks_by_book ON bookmarks(book_id, segment, offset);

CREATE TABLE collections (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE collection_books (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  book_id       TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  PRIMARY KEY (collection_id, book_id)
) WITHOUT ROWID;
CREATE INDEX collection_books_by_book ON collection_books(book_id);
