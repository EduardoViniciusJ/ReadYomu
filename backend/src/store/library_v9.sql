-- readyomu.db, version 9: the chat tabs of each book (T56b). Only the id of the
-- conversation in the AI program, never its text. Published migrations are never
-- edited.
CREATE TABLE ai_chats (
  id           TEXT PRIMARY KEY,             -- UUID v7
  book_id      TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  agent        TEXT NOT NULL,                -- claude, codex, opencode
  number       INTEGER NOT NULL,             -- "Claude Code 2"
  conversation TEXT NOT NULL,                -- its id in the program
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  UNIQUE (book_id, agent, number)
);
