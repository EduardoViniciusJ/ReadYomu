-- readyomu.db, version 8: the canvas of each book. Published migrations are never
-- edited. Rust validates the kinds, the colors, the limits and that nothing points
-- to another book.
CREATE TABLE canvas_nodes (
  id           TEXT PRIMARY KEY,             -- UUID, made by the interface
  book_id      TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,                -- highlight, note, text, group
  -- What the card shows. Deleting it turns the card into text before, in the same
  -- transaction, so these have no action of their own.
  highlight_id TEXT REFERENCES highlights(id),
  note_id      TEXT REFERENCES notes(id),
  group_id     TEXT REFERENCES canvas_nodes(id) ON DELETE SET NULL,
  x            REAL NOT NULL,                -- on the board, not inside the group
  y            REAL NOT NULL,
  w            REAL NOT NULL,
  h            REAL NOT NULL,
  body         TEXT NOT NULL,                -- of a text card; the title of a group
  color        TEXT,                         -- a highlight's, or #rrggbb; NULL: the highlight's, or none
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX canvas_nodes_by_book ON canvas_nodes(book_id);
CREATE INDEX canvas_nodes_by_highlight ON canvas_nodes(highlight_id);
CREATE INDEX canvas_nodes_by_note ON canvas_nodes(note_id);
CREATE INDEX canvas_nodes_by_group ON canvas_nodes(group_id);

CREATE TABLE canvas_edges (
  id         TEXT PRIMARY KEY,
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  from_id    TEXT NOT NULL REFERENCES canvas_nodes(id) ON DELETE CASCADE,
  to_id      TEXT NOT NULL REFERENCES canvas_nodes(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX canvas_edges_by_book ON canvas_edges(book_id);
CREATE INDEX canvas_edges_by_from ON canvas_edges(from_id);
CREATE INDEX canvas_edges_by_to ON canvas_edges(to_id);

-- Only the boards with a color of their own.
CREATE TABLE canvas_backgrounds (
  book_id TEXT PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
  color   TEXT NOT NULL                      -- #rrggbb
);
