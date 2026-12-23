-- readyomu.db, version 5: the no-spoiler mode of the AI tools was dropped (T35),
-- so its column goes. Published migrations are never edited.
ALTER TABLE books DROP COLUMN no_spoiler;
