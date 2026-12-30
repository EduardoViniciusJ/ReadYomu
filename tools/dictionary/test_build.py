"""python -m unittest discover tools/dictionary"""
import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import build


def pt(word, sense="", tags=(), lang="Portuguese", code="pt"):
    return {"lang": lang, "code": code, "sense": sense, "word": word, "tags": list(tags)}


def line(word, pos, translations=(), **more):
    entry = {"word": word, "pos": pos, "lang_code": "en", "senses": [{"glosses": ["x"]}], **more}
    return json.dumps({**entry, "translations": list(translations)})


def form_of(word, *tags):
    return [{"tags": ["form-of", *tags], "form_of": [{"word": word}]}]


def alt_of(word, *tags):
    return [{"tags": ["alt-of", *tags], "alt_of": [{"word": word}]}]


class BuildTest(unittest.TestCase):
    def pack(self, *lines):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / "dictionary.sqlite"
        entries = [entry for entry in map(build.read_entry, lines) if entry]
        build.write_pack(entries, path)
        database = sqlite3.connect(path)
        self.addCleanup(database.close)
        return lambda sql: self.rows(database, sql)

    def rows(self, database, sql):
        try:
            return database.execute(sql).fetchall()
        except sqlite3.OperationalError as error:
            self.fail(error)

    def test_only_portuguese_gets_in(self):
        ask = self.pack(
            line("book", "noun", [pt("livro", "bound sheets"), pt("libro", "bound sheets", lang="Spanish", code="es")]),
            line("gizmo", "noun", [pt("chisme", lang="Spanish", code="es")]),
            line("Buch", "noun", [pt("livro")], lang_code="de"),
        )
        self.assertEqual(ask("SELECT key, word, pos FROM entries"), [("book", "book", "noun")])
        self.assertEqual(ask("SELECT position, text, hint, region FROM senses"), [(0, "livro", "bound sheets", None)])

    def test_keeps_where_each_word_is_said(self):
        ask = self.pack(line("mouse", "noun", [
            pt("rato", "device", ["Portugal", "masculine"]),
            pt("mouse", "device", ["Brazil", "masculine"]),
            pt("rato", "animal", ["Brazil", "Portugal"]),
            pt("usuário", "x", lang="Brazilian Portuguese"),
            pt("utilizador", "x", lang="European Portuguese"),
        ]))
        self.assertEqual(
            ask("SELECT text, region FROM senses ORDER BY position"),
            [("rato", "PT"), ("mouse", "BR"), ("rato", None), ("usuário", "BR"), ("utilizador", "PT")],
        )

    def test_a_form_leads_to_its_base(self):
        ask = self.pack(
            line("go", "verb", [pt("ir")], forms=[
                {"form": "going", "tags": ["present", "participle"]},
                {"form": "yode", "tags": ["obsolete", "past"]},
                {"form": "more go", "tags": ["comparative"]},
                {"form": "go", "tags": ["canonical"]},
            ]),
            line("went", "verb", senses=form_of("go", "past")),
        )
        self.assertEqual(
            ask("SELECT key, base, pos, rare FROM forms ORDER BY key"),
            [("going", "go", "verb", 0), ("went", "go", "verb", 0), ("yode", "go", "verb", 1)],
        )
        self.assertEqual(ask("SELECT word FROM entries"), [("go",)])

    def test_a_form_that_is_also_common_is_not_rare(self):
        ask = self.pack(
            line("see", "verb", [pt("ver")], forms=[{"form": "saw", "tags": ["past"]}]),
            line("saw", "verb", senses=form_of("see", "nonstandard", "participle")),
        )
        self.assertEqual(ask("SELECT key, base, rare FROM forms"), [("saw", "see", 0)])

    def test_another_spelling_leads_to_the_one_with_translations(self):
        ask = self.pack(
            line("color", "noun", [pt("cor")]),
            line("colour", "noun", senses=alt_of("color", "alternative", "UK")),
            line("colours", "noun", senses=form_of("colour", "plural")),
            line("TV", "noun", senses=alt_of("color", "initialism", "abbreviation")),
        )
        self.assertEqual(
            ask("SELECT key, base FROM forms ORDER BY key"),
            [("colour", "color"), ("colours", "color")],
        )

    def test_forms_that_lead_nowhere_stay_out(self):
        ask = self.pack(
            line("wag", "verb", [pt("abanar")], forms=[{"form": "wags", "tags": ["present"]}]),
            line("wugs", "noun", senses=form_of("wug", "plural")),
            line("aa", "noun", senses=form_of("bb")),
            line("bb", "noun", senses=form_of("aa")),
        )
        self.assertEqual(ask("SELECT key FROM forms"), [("wags",)])

    def test_picks_the_american_pronunciation_and_not_a_weak_one(self):
        sounds = [
            {"ipa": "/ɡə/", "note": "weak form"},
            {"ipa": "/ɡəʊ/", "tags": ["UK"]},
            {"ipa": "[ɡoʊ̯]", "tags": ["US"]},
            {"ipa": "/ɡoʊ/", "tags": ["General-American"]},
        ]
        ask = self.pack(
            line("go", "verb", [pt("ir")], sounds=sounds),
            line("goer", "noun", [pt("frequentador")], sounds=sounds[:2]),
        )
        self.assertEqual(ask("SELECT ipa FROM entries ORDER BY id"), [("/ɡoʊ/",), ("/ɡəʊ/",)])

    def test_leaves_out_what_is_not_a_translation(self):
        ask = self.pack(line("one", "pron", [
            {"lang": "Portuguese", "code": "pt", "sense": "impersonal", "note": "not translated"},
            pt("se", "impersonal"),
            pt("  se ", "impersonal"),
            pt("x" * 101, "impersonal"),
            pt("um", "break [existing translations are to be checked]"),
            pt("uno", "h" * 200),
        ]))
        self.assertEqual(
            ask("SELECT text, hint FROM senses ORDER BY position"),
            [("se", "impersonal"), ("um", "break"), ("uno", "h" * 119 + "…")],
        )

    def test_keys_ignore_case_spaces_and_the_kind_of_apostrophe(self):
        self.assertEqual(build.word_key(" Don\u2019t "), "don't")
        self.assertEqual(build.word_key("give\n up"), "give up")
        self.assertEqual(build.word_key("beau\u00adtiful"), "beautiful")

    def test_says_where_it_comes_from(self):
        ask = self.pack(line("book", "noun", [pt("livro")]))
        self.assertEqual(dict(ask("SELECT name, value FROM info")), {
            "name": "Wiktionary",
            "license": "CC BY-SA 4.0",
            "url": "https://en.wiktionary.org/wiki/{word}#English",
            "from": "en",
            "to": "pt",
        })


if __name__ == "__main__":
    unittest.main()
