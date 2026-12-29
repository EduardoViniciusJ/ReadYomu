-- A dictionary: one read-only file, made by tools/dictionary/build.py or by an import.
-- `word_key` (crates/dictionary) and `word_key` (build.py) write the keys the same way.

-- name, license, url, from, to. `{word}` in the url is where the word goes.
CREATE TABLE info (
    name  TEXT PRIMARY KEY,
    value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE entries (
    id   INTEGER PRIMARY KEY,
    key  TEXT NOT NULL,
    word TEXT NOT NULL,
    pos  TEXT,
    ipa  TEXT,
    note TEXT
);
CREATE INDEX entries_by_key ON entries (key);

CREATE TABLE senses (
    entry    INTEGER NOT NULL REFERENCES entries (id),
    position INTEGER NOT NULL,
    text     TEXT NOT NULL,
    hint     TEXT,
    region   TEXT,
    PRIMARY KEY (entry, position)
) WITHOUT ROWID;

-- `went` leads to `go`. An empty `pos` is any part of speech.
CREATE TABLE forms (
    key  TEXT NOT NULL,
    base TEXT NOT NULL,
    pos  TEXT NOT NULL,
    rare INTEGER NOT NULL,
    PRIMARY KEY (key, base, pos)
) WITHOUT ROWID;
