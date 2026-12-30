-- readyomu.db, version 22: which cards of the canvas the AI made, and which ones are
-- still where it put them, so that it may arrange them (T40). Published migrations are never edited.
ALTER TABLE canvas_nodes ADD COLUMN source TEXT NOT NULL DEFAULT 'user';     -- user, ai
ALTER TABLE canvas_nodes ADD COLUMN ai_place TEXT;  -- JSON [x, y, w, h]: where the AI last put it
