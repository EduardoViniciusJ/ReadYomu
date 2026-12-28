-- readyomu.db, version 14: what the AI remembers (T57). Short facts, never the
-- conversation. Published migrations are never edited. The limits are in Rust.
CREATE TABLE book_memories (
  id         TEXT PRIMARY KEY,               -- UUID v7
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX book_memories_by_book ON book_memories(book_id);

-- About the user, for every book. The AI gets only the approved ones.
CREATE TABLE user_memories (
  id         TEXT PRIMARY KEY,               -- UUID v7
  body       TEXT NOT NULL,
  approved   INTEGER NOT NULL DEFAULT 0,     -- 1 only after the click of the user
  from_book  TEXT REFERENCES books(id) ON DELETE SET NULL,  -- open when it was saved
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- One row. Here and not in the preferences: a broken preferences file goes back to
-- the defaults, which would turn the memory on again.
CREATE TABLE memory_settings (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  user_on     INTEGER NOT NULL,              -- the memory about the user
  notice_seen INTEGER NOT NULL               -- the notice of the first save was read
);
INSERT INTO memory_settings (id, user_on, notice_seen) VALUES (1, 1, 0);
