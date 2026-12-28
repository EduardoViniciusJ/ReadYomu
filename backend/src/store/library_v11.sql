-- readyomu.db, version 11: the drawing on the canvas of each book. Published
-- migrations are never edited. Rust validates the tools, the colors and the limits.
CREATE TABLE canvas_strokes (
  id          TEXT PRIMARY KEY,              -- UUID, made by the interface
  book_id     TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  tool        TEXT NOT NULL,                 -- pen, marker
  color       TEXT,                          -- #rrggbb; NULL: the one that reads on the board
  size        REAL NOT NULL,
  points      TEXT NOT NULL,                 -- JSON, [x, y, x, y, ...] on the board
  pressures   TEXT,                          -- JSON, one for each point; NULL without a real pen
  point_count INTEGER NOT NULL,
  drawn_at    INTEGER NOT NULL,              -- the order on the board; a stroke that comes back keeps it
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX canvas_strokes_by_book ON canvas_strokes(book_id, drawn_at);
