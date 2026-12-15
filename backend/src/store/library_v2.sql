-- readyomu.db, version 2: highlights and notes. Published migrations are never edited.
-- `segment` and `offset` order them (see version 1). Rust validates the anchor, the
-- color and the source.
CREATE TABLE highlights (
  id         TEXT PRIMARY KEY,               -- UUID v7
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  segment    INTEGER NOT NULL,
  offset     INTEGER NOT NULL,
  anchor     TEXT NOT NULL,                  -- JSON: epub {cfi} | txt {cfi,start,end}
                                             --   | pdf {parts:[{page,start,end,rects}]}
  quote      TEXT NOT NULL,                  -- the highlighted text
  prefix     TEXT NOT NULL DEFAULT '',       -- text right before it
  suffix     TEXT NOT NULL DEFAULT '',       -- text right after it
  color      TEXT NOT NULL,                  -- yellow, green, blue, pink, orange
  note       TEXT,
  orphan     INTEGER NOT NULL DEFAULT 0,     -- the text was not found in the book
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX highlights_by_book ON highlights(book_id, segment, offset);

CREATE TABLE notes (
  id         TEXT PRIMARY KEY,
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  segment    INTEGER,                        -- NULL: a note of the whole book
  offset     INTEGER,
  anchor     TEXT,                           -- JSON: epub and txt {cfi} | pdf {page,y}
  body       TEXT NOT NULL,
  source     TEXT NOT NULL DEFAULT 'user',   -- user, ai
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX notes_by_book ON notes(book_id, segment, offset);
