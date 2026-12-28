-- readyomu.db, version 12: how the pages of each PDF are shown, and how far across the
-- page a place is. Published migrations are never edited. The arrangement goes with the
-- book, like its notebook (version 7).
CREATE TABLE pdf_views (
  book_id      TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  crop_margins INTEGER NOT NULL,
  split_pages  INTEGER NOT NULL,
  turn         INTEGER NOT NULL,             -- degrees clockwise, of every page
  page_turns   TEXT NOT NULL,                -- JSON: [{page,turn}], the pages turned alone
  content      TEXT,                         -- JSON: {odd,even}, what the margins leave
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

-- PDF only, from 0 to 1000; NULL in a whole, upright page.
ALTER TABLE positions ADD COLUMN x INTEGER;
ALTER TABLE bookmarks ADD COLUMN x INTEGER;
