-- readyomu.db, version 17: what each highlight color means to the user, in every book.
-- Published migrations are never edited. The limits are in Rust.
-- Here and not in the preferences: a broken preferences file goes back to the defaults,
-- which would lose the names.
CREATE TABLE highlight_color_names (
  color TEXT PRIMARY KEY,                    -- yellow, green, blue, pink, orange
  name  TEXT NOT NULL
) WITHOUT ROWID;
