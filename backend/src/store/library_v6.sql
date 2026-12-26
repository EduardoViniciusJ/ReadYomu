-- readyomu.db, version 6: who made a highlight, like the notes have since version 2
-- (T36). Published migrations are never edited.
ALTER TABLE highlights ADD COLUMN source TEXT NOT NULL DEFAULT 'user';  -- user, ai
