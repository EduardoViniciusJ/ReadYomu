-- readyomu.db, version 21: the language the user says a book is in (T25). Empty while
-- the app tells it from the text. Published migrations are never edited.
ALTER TABLE books ADD COLUMN source_language TEXT;
