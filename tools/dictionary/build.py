"""Makes the English to Portuguese dictionary of the app from an extract of Wiktionary.

Usage: build.py EXTRACT.jsonl.gz DICTIONARY.sqlite
"""
import gzip
import json
import sqlite3
import sys
from pathlib import Path

SCHEMA = Path(__file__).parents[2] / "backend/src/dictionary/dictionary.sql"
INFO = {
    "name": "Wiktionary",
    "license": "CC BY-SA 4.0",
    "url": "https://en.wiktionary.org/wiki/{word}#English",
    "from": "en",
    "to": "pt",
}

LANGUAGES = {"Portuguese": None, "Brazilian Portuguese": "BR", "European Portuguese": "PT"}
REGIONS = {
    "Brazil": "BR", "Brazilian": "BR", "South-Brazil": "BR",
    "Portugal": "PT", "European": "PT", "Europe": "PT", "Madeira": "PT",
}
# A form with one of these is seldom the word the reader has in front.
RARE = {
    "alternative", "archaic", "childish", "dated", "dialectal", "eye-dialect", "humorous", "hypercorrect",
    "misspelling", "nonstandard", "obsolete", "pronunciation-spelling", "proscribed", "rare", "uncommon",
}
# Another way to write a word, and not a short one for something longer.
SPELLING = {"alternative", "misspelling", "pronunciation-spelling"}
# Not forms of the word, but notes of the tables where the forms are.
NOT_FORMS = {"canonical", "table-tags", "inflection-template", "romanization", "error-unknown-tag", "abbreviation", "initialism"}
AFFIXES = {"prefix", "suffix", "infix", "interfix", "circumfix"}

LONGEST_WORD = 100
LONGEST_HINT = 120
# From a form to another spelling and from there to the word with the translations.
STEPS = 3


def word_key(word):
    """The same as `word_key` in crates/dictionary."""
    for apostrophe in "\u2018\u2019\u02bc":
        word = word.replace(apostrophe, "'")
    return " ".join(word.replace("\u00ad", "").split()).lower()


def read_entry(line):
    """What the dictionary keeps of one line of the extract, or nothing."""
    entry = json.loads(line)
    word = entry.get("word")
    if entry.get("lang_code") != "en" or not word or entry.get("pos") in AFFIXES:
        return None
    return {
        "word": word,
        "pos": entry.get("pos"),
        "ipa": pronunciation(entry.get("sounds", [])),
        "senses": senses(entry),
        "forms": inflections(entry),
        "bases": bases(entry),
    }


def senses(entry):
    """(text, hint, region) of each translation, once each."""
    found = [*entry.get("translations", ()), *(t for s in entry["senses"] for t in s.get("translations", ()))]
    kept = {}
    for one in found:
        text = " ".join((one.get("word") or "").split())
        if one.get("lang") in LANGUAGES and 0 < len(text) <= LONGEST_WORD:
            kept[text, hint(one.get("sense")), region(one)] = None
    return list(kept)


def hint(sense):
    # What the editors tell each other comes in brackets.
    text = " ".join((sense or "").split("[")[0].split())
    if len(text) > LONGEST_HINT:
        text = text[:LONGEST_HINT - 1].rstrip() + "…"
    return text or None


def region(translation):
    said = {REGIONS[tag] for tag in translation.get("tags", ()) if tag in REGIONS}
    said.add(LANGUAGES[translation["lang"]])
    said.discard(None)
    return said.pop() if len(said) == 1 else None


def pronunciation(sounds):
    """Between slashes, American when there is one."""
    broad = [s for s in sounds if s.get("ipa", "").startswith("/")]
    broad.sort(key=lambda s: ("note" in s, not {"US", "General-American"} & set(s.get("tags", ()))))
    return broad[0]["ipa"] if broad else None


def inflections(entry):
    """(form, rare) of the forms the entry lists."""
    for form in entry.get("forms", ()):
        tags = set(form.get("tags", ()))
        # `more stubborn` is not a word to point at.
        if " " in entry["word"] or " " not in form["form"]:
            if not tags & NOT_FORMS:
                yield form["form"], bool(tags & RARE)


def bases(entry):
    """(base, rare) of the words this entry says it is a form of."""
    for sense in entry["senses"]:
        tags = set(sense.get("tags", ()))
        for base in sense.get("form_of", ()):
            yield base["word"], bool(tags & RARE)
        if tags & SPELLING:
            for base in sense.get("alt_of", ()):
                # The alternative of today is as good as the other.
                yield base["word"], bool(tags & (RARE - {"alternative"}))


def write_pack(entries, path):
    """Only words with translations, and the forms that lead to them."""
    links = {}
    with_senses = set()
    database = sqlite3.connect(path)
    database.executescript(SCHEMA.read_text(encoding="utf-8"))
    database.executemany("INSERT INTO info VALUES (?, ?)", INFO.items())
    for entry in entries:
        key, pos = word_key(entry["word"]), entry["pos"] or ""
        for form, rare in entry["forms"]:
            link(links, word_key(form), key, pos, rare)
        for base, rare in entry["bases"]:
            link(links, key, word_key(base), pos, rare)
        if entry["senses"]:
            with_senses.add((key, pos))
            add_entry(database, key, entry)
    database.executemany("INSERT INTO forms VALUES (?, ?, ?, ?)", sorted(resolved(links, with_senses)))
    database.commit()
    database.execute("VACUUM")
    database.close()


def add_entry(database, key, entry):
    row = database.execute(
        "INSERT INTO entries (key, word, pos, ipa) VALUES (?, ?, ?, ?)",
        (key, entry["word"], entry["pos"], entry["ipa"]),
    )
    rows = ((row.lastrowid, position, *sense) for position, sense in enumerate(entry["senses"]))
    database.executemany("INSERT INTO senses VALUES (?, ?, ?, ?, ?)", rows)


def link(links, form, base, pos, rare):
    if form and base and form != base:
        known = links.setdefault((form, pos), {})
        known[base] = known.get(base, True) and rare


def resolved(links, with_senses):
    """(form, base, pos, rare) where every base has translations."""
    for (form, pos), known in links.items():
        reached, waiting = {}, dict(known)
        for _ in range(STEPS):
            following = {}
            for base, rare in waiting.items():
                if (base, pos) in with_senses:
                    reached[base] = reached.get(base, True) and rare
                    continue
                for further, also in links.get((base, pos), {}).items():
                    following[further] = following.get(further, True) and (rare or also)
            waiting = following
        reached.pop(form, None)
        for base, rare in reached.items():
            yield form, base, pos, int(rare)


def main(extract, path):
    Path(path).unlink(missing_ok=True)
    with gzip.open(extract, "rt", encoding="utf-8") as lines:
        write_pack(filter(None, map(read_entry, lines)), path)


if __name__ == "__main__":
    main(*sys.argv[1:])
