-- ocr.db: the text read from the pages that are pictures, and where each word is. It can
-- be built again by reading the pages again. Bump VERSION in ocr.rs when this changes.
CREATE TABLE ocr_books (
  book_id  TEXT PRIMARY KEY,
  language TEXT NOT NULL,                    -- of the engine; empty while not known
  stopped  INTEGER NOT NULL,                 -- the user cancelled
  choice   TEXT                              -- the language of the book for the user, then
);

CREATE TABLE ocr_pages (
  book_id  TEXT NOT NULL,
  segment  INTEGER NOT NULL,
  engine   TEXT NOT NULL,                    -- who read it, and in which language
  language TEXT NOT NULL,
  page     TEXT NOT NULL,                    -- JSON of the domain `OcrPage`
  PRIMARY KEY (book_id, segment)
);
