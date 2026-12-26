-- readyomu.db, version 10: the colors of the boards, for the libraries that went
-- through version 8 before it had this table. In the others it changes nothing.
-- Published migrations are never edited.
CREATE TABLE IF NOT EXISTS canvas_backgrounds (
  book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  color   TEXT NOT NULL                      -- #rrggbb
);
