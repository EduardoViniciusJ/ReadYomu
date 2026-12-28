-- readyomu.db, version 13: pictures, pages of the book and shapes on the canvas.
-- Published migrations are never edited. Rust validates the kinds, the shapes, the
-- limits, and that each card has only what its kind shows.
CREATE TABLE canvas_images (
  id         TEXT PRIMARY KEY,               -- UUID; the file is canvas-images/<book_id>/<id>.<kind>
  book_id    TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,                  -- jpg, png, webp
  width      INTEGER NOT NULL,
  height     INTEGER NOT NULL,
  bytes      INTEGER NOT NULL,               -- size of the file
  created_at INTEGER NOT NULL
);
CREATE INDEX canvas_images_by_book ON canvas_images(book_id);

-- Of an image card, and of a page of a PDF: its photo. A picture goes only after the
-- cards that show it.
ALTER TABLE canvas_nodes ADD COLUMN image_id TEXT REFERENCES canvas_images(id);
-- Of a page card: where it is in the book, like the place of a note.
ALTER TABLE canvas_nodes ADD COLUMN segment INTEGER;
ALTER TABLE canvas_nodes ADD COLUMN offset INTEGER;
ALTER TABLE canvas_nodes ADD COLUMN anchor TEXT;     -- JSON: epub and txt {cfi} | pdf {page,y}
ALTER TABLE canvas_nodes ADD COLUMN shape TEXT;      -- of a shape card: rectangle, ellipse, diamond
CREATE INDEX canvas_nodes_by_image ON canvas_nodes(image_id);
