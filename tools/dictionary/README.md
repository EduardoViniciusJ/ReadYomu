# The English to Portuguese dictionary

`build.py` makes the file the app downloads with the offline translator: the words of the English Wiktionary that have a Portuguese translation, with their part of speech, pronunciation and forms ("went" leads to "go"). It needs only Python 3.12 or newer.

```
python -m unittest discover tools/dictionary
python tools/dictionary/build.py kaikki.org-dictionary-English.jsonl.gz dictionary.sqlite
```

The schema is in `backend/src/dictionary/dictionary.sql`. The same extract, with the same SQLite, gives the same file, byte by byte.

## The published one

| | |
|---|---|
| Extract | https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz, of 2026-10-30, 534,186,395 bytes |
| SHA-256 of the extract | `4d03b6cba283744756c57ff661c2c6cbfe34fcf8ff513a966576cf7d97e91a99` |
| Made with | Python 3.12.10, SQLite 3.49.1 |
| Dictionary | 12,554,240 bytes: 58,306 entries, 101,516 translations, 112,878 forms |
| SHA-256 of the dictionary | `014e236b867368ebb23045b5a2cea277084b9bd993955dec6def9d3c3dfbce7c` |

The address of the extract always has the latest one: the hash tells which one this was.

## License

The texts are from Wiktionary, by its contributors, under CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). The dictionary is a changed version of them and has the same license. The extract is made with wiktextract (https://github.com/tatuylonen/wiktextract); it asks for this citation: Tatu Ylonen, "Wiktextract: Wiktionary as Machine-Readable Structured Data", LREC 2022, pp. 1317-1325.
