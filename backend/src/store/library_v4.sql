-- readyomu.db, version 4: the no-spoiler mode of the AI tools (T35), per book and
-- off by default. Published migrations are never edited.
ALTER TABLE books ADD COLUMN no_spoiler INTEGER NOT NULL DEFAULT 0;
