-- readyomu.db, version 23: what was said in the chats of the AI panel. Never what a tool
-- gave back: that is text of the book. Published migrations are never edited.
CREATE TABLE ai_messages (
  chat_id    TEXT NOT NULL REFERENCES ai_chats(id) ON DELETE CASCADE,
  number     INTEGER NOT NULL,              -- its place in the chat, from 1
  speaker    TEXT NOT NULL,                 -- user, ai
  parts      TEXT NOT NULL,                 -- JSON: the text and the actions, in order
  state      TEXT NOT NULL,                 -- JSON: how it ended
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, number)
) WITHOUT ROWID;

-- The program lost the conversation of the chat, and remembers only from the message with
-- this number on. Null: it remembers all of it.
ALTER TABLE ai_chats ADD COLUMN remembers_from INTEGER;
