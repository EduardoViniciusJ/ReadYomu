//! Importing a StarDict dictionary: files that come from anywhere.

mod common;

use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

use common::data_dir;
use flate2::{Compression, write::GzEncoder};
use readyomu_dictionary::WordSenses;
use readyomu_lib::dictionary::{Dictionaries, MAX_IMPORTED, Shelved};

/// What goes into the files of a dictionary. The tests spoil some of it.
struct Files {
    ifo: String,
    idx: Vec<u8>,
    dict: Vec<u8>,
    syn: Vec<u8>,
}

fn files(name: &str, types: &str, words: &[(&str, &str)], synonyms: &[(&str, u32)]) -> Files {
    let (mut idx, mut dict, mut syn) = (Vec::new(), Vec::new(), Vec::new());
    for (word, article) in words {
        idx.extend(word.as_bytes());
        idx.push(0);
        idx.extend((dict.len() as u32).to_be_bytes());
        idx.extend((article.len() as u32).to_be_bytes());
        dict.extend(article.as_bytes());
    }
    for (word, of) in synonyms {
        syn.extend(word.as_bytes());
        syn.push(0);
        syn.extend(of.to_be_bytes());
    }
    let ifo = format!(
        "StarDict's dict ifo file\nversion=2.4.2\nbookname={name}\nwordcount={}\n\
         synwordcount={}\nidxfilesize={}\nsametypesequence={types}\nwebsite=https://example.org\n",
        words.len(),
        synonyms.len(),
        idx.len()
    );
    Files {
        ifo,
        idx,
        dict,
        syn,
    }
}

fn small(name: &str) -> Files {
    let words = [
        ("go", "<b>ir</b><script>alert(1)</script>"),
        ("Mouse", "rato"),
    ];
    files(name, "h", &words, &[("went", 0), ("mice", 1)])
}

fn gzip(bytes: &[u8]) -> Vec<u8> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
    encoder.write_all(bytes).unwrap();
    encoder.finish().unwrap()
}

struct Setup {
    dir: PathBuf,
    shelf: Dictionaries,
}

impl Setup {
    fn new(test: &str) -> Self {
        let dir = data_dir(test);
        fs::create_dir_all(dir.join("source")).unwrap();
        let ours = Shelved {
            id: "en-pt".to_owned(),
            path: dir.join("ours.sqlite"),
        };
        let shelf = Dictionaries::new(dir.join("imported"), ours);
        Self { dir, shelf }
    }

    fn write(&self, name: &str, bytes: impl AsRef<[u8]>) -> PathBuf {
        let path = self.dir.join("source").join(name);
        fs::write(&path, bytes).unwrap();
        path
    }

    /// The files, not compressed. Gives the one the user chooses.
    fn save(&self, files: &Files) -> PathBuf {
        self.write("a.idx", &files.idx);
        self.write("a.dict", &files.dict);
        self.write("a.syn", &files.syn);
        self.write("a.ifo", &files.ifo)
    }

    fn import(&self, ifo: &Path) -> Result<String, &'static str> {
        let imported = self.shelf.import(ifo, "en", "pt-BR");
        imported.map_err(|error| error.code())
    }

    /// The dictionary is refused, and nothing of it stays.
    fn refuse(&self, ifo: &Path, code: &str) {
        assert_eq!(self.import(ifo), Err(code));
        let left = fs::read_dir(self.dir.join("imported"));
        assert_eq!(left.map_or(0, Iterator::count), 0, "after {code}");
    }

    fn look_up(&self, word: &str) -> Vec<WordSenses> {
        self.shelf.look_up(word, "en", "pt", |_| true)
    }
}

#[test]
fn an_imported_dictionary_answers_with_text() {
    let setup = Setup::new("stardict-import");
    let ifo = setup.save(&small("Mine"));
    let before = fs::read(&ifo).unwrap();
    let id = setup.import(&ifo).unwrap();

    let found = setup.look_up("GO");
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].base, None);
    assert_eq!(found[0].credit.name, "Mine");
    assert_eq!(found[0].credit.license, None);
    assert_eq!(found[0].credit.url.as_deref(), Some("https://example.org"));
    assert_eq!(found[0].entries[0].note.as_deref(), Some("ir"));
    assert_eq!(found[0].entries[0].senses, []);

    let list = setup.shelf.list();
    assert_eq!(list.len(), 1);
    assert_eq!(
        (list[0].id.as_str(), list[0].ours, list[0].words),
        (id.as_str(), false, 2)
    );
    assert_eq!(list[0].info.from, "en");
    assert_eq!(list[0].info.to, "pt-BR");
    assert_eq!(fs::read(&ifo).unwrap(), before);
}

#[test]
fn other_names_lead_to_their_word() {
    let setup = Setup::new("stardict-synonyms");
    setup.import(&setup.save(&small("Mine"))).unwrap();
    for (word, base) in [("went", "go"), ("mice", "Mouse")] {
        let found = setup.look_up(word);
        assert_eq!(found.len(), 1, "{word}");
        assert_eq!(found[0].base.as_deref(), Some(base));
    }
}

#[test]
fn the_files_may_be_compressed_and_the_other_names_missing() {
    let setup = Setup::new("stardict-compressed");
    let files = files("Mine", "m", &[("go", "ir")], &[]);
    setup.write("b.idx.gz", gzip(&files.idx));
    setup.write("b.dict.dz", gzip(&files.dict));
    let ifo = setup.write("b.ifo", &files.ifo);
    setup.import(&ifo).unwrap();
    assert_eq!(setup.look_up("go").len(), 1);
}

#[test]
fn a_compression_bomb_is_refused() {
    let setup = Setup::new("stardict-bomb");
    let files = small("Mine");
    let ifo = setup.write("a.ifo", &files.ifo);
    setup.write("a.dict", &files.dict);
    setup.write("a.idx.gz", gzip(&vec![0; 64 * 1024 * 1024 + 1]));
    setup.refuse(&ifo, "dictionary_too_large");
}

#[test]
fn files_that_do_not_agree_are_refused() {
    let setup = Setup::new("stardict-corrupted");
    let mut spoiled = small("Mine");
    spoiled.idx.pop();
    setup.refuse(&setup.save(&spoiled), "dictionary_corrupted");

    let mut spoiled = small("Mine");
    spoiled.dict.pop();
    setup.refuse(&setup.save(&spoiled), "dictionary_corrupted");

    let mut spoiled = small("Mine");
    spoiled.syn.pop();
    setup.refuse(&setup.save(&spoiled), "dictionary_corrupted");

    let good = small("Mine");
    let ifo = setup.save(&good);
    fs::remove_file(setup.dir.join("source").join("a.dict")).unwrap();
    let mut packed = gzip(&good.dict);
    packed.truncate(packed.len() / 2);
    setup.write("a.dict.dz", packed);
    setup.refuse(&ifo, "dictionary_corrupted");
}

#[test]
fn a_dictionary_without_its_files_is_refused() {
    let setup = Setup::new("stardict-incomplete");
    for missing in ["a.idx", "a.dict"] {
        let ifo = setup.save(&small("Mine"));
        fs::remove_file(setup.dir.join("source").join(missing)).unwrap();
        setup.refuse(&ifo, "dictionary_incomplete");
    }
}

#[test]
fn a_word_has_no_characters_that_nobody_sees() {
    let setup = Setup::new("stardict-hidden");
    let words = [("go\u{202e}", "ir")];
    let ifo = setup.save(&files("Mine", "m", &words, &[("went", 0)]));
    setup.import(&ifo).unwrap();
    assert_eq!(setup.look_up("go").len(), 1);
    assert_eq!(setup.look_up("went")[0].base.as_deref(), Some("go"));
}

/// As in a real one: it says it has other names, and the file never came with it.
#[test]
fn a_dictionary_without_its_other_names_still_answers() {
    let setup = Setup::new("stardict-no-synonyms");
    let ifo = setup.save(&small("Mine"));
    fs::remove_file(setup.dir.join("source").join("a.syn")).unwrap();
    setup.import(&ifo).unwrap();
    assert_eq!(setup.look_up("go").len(), 1);
    assert_eq!(setup.look_up("went"), []);
}

#[test]
fn something_else_is_refused() {
    let setup = Setup::new("stardict-something-else");
    setup.refuse(&setup.write("x.ifo", "hello"), "dictionary_not_stardict");
    setup.refuse(
        &setup.write("x.ifo", [0xff, 0xfe, 0]),
        "dictionary_not_stardict",
    );
    setup.refuse(
        &setup.write("x.ifo", " ".repeat(64 * 1024 + 1)),
        "dictionary_not_stardict",
    );
    let ifo = setup.save(&small("Mine"));
    let renamed = ifo.with_extension("txt");
    fs::rename(ifo, &renamed).unwrap();
    setup.refuse(&renamed, "dictionary_not_stardict");
    setup.refuse(&setup.dir.join("nothing.ifo"), "dictionary_unreadable");
}

#[test]
fn a_dictionary_with_no_word_to_find_is_refused() {
    let setup = Setup::new("stardict-no-words");
    let long = "a".repeat(300);
    let ifo = setup.save(&files(
        "Mine",
        "m",
        &[(&long, "x"), (" ", "y"), ("z", "")],
        &[],
    ));
    setup.refuse(&ifo, "dictionary_corrupted");
}

#[test]
fn there_is_a_limit_and_removing_makes_room() {
    let setup = Setup::new("stardict-limit");
    let mut ids = Vec::new();
    for number in 0..MAX_IMPORTED {
        let ifo = setup.save(&small(&format!("Number {number}")));
        ids.push(setup.import(&ifo).unwrap());
    }
    let ifo = setup.save(&small("One more"));
    assert_eq!(setup.import(&ifo), Err("dictionary_shelf_full"));

    setup.shelf.remove(&ids[0]).unwrap();
    assert_eq!(setup.shelf.list().len(), MAX_IMPORTED - 1);
    assert!(setup.import(&ifo).is_ok());
    let first = setup.look_up("go").remove(0);
    assert_eq!(first.credit.name, "Number 1");
}

#[test]
fn only_an_imported_one_can_be_removed() {
    let setup = Setup::new("stardict-remove");
    let id = setup.import(&setup.save(&small("Mine"))).unwrap();
    fs::write(setup.dir.join("other.sqlite"), "x").unwrap();
    for wrong in [
        "",
        "en-pt",
        "../other",
        "..\\other",
        "x",
        &id.to_uppercase(),
    ] {
        let error = setup.shelf.remove(wrong).unwrap_err();
        assert_eq!(error.code(), "dictionary_not_found", "{wrong}");
    }
    assert!(setup.dir.join("other.sqlite").exists());
    assert_eq!(setup.shelf.list().len(), 1);
    setup.shelf.remove(&id).unwrap();
    assert!(setup.shelf.list().is_empty());
}

#[test]
fn the_same_dictionary_does_not_come_in_twice() {
    let setup = Setup::new("stardict-twice");
    let ifo = setup.save(&small("Mine"));
    setup.import(&ifo).unwrap();
    assert_eq!(setup.import(&ifo), Err("dictionary_already_there"));
    assert_eq!(setup.shelf.list().len(), 1);
}

#[test]
fn what_a_closed_app_left_behind_goes_away() {
    let setup = Setup::new("stardict-leftovers");
    let folder = setup.dir.join("imported");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("x.sqlite.part"), "x").unwrap();
    let again = Setup {
        shelf: Dictionaries::new(
            folder.clone(),
            Shelved {
                id: "en-pt".to_owned(),
                path: "x".into(),
            },
        ),
        dir: setup.dir,
    };
    assert!(again.shelf.list().is_empty());
    assert_eq!(fs::read_dir(folder).unwrap().count(), 0);
}

#[test]
fn one_that_explains_words_in_their_own_language_answers_every_reader() {
    let setup = Setup::new("stardict-same-language");
    let ifo = setup.save(&small("Mine"));
    setup.shelf.import(&ifo, "en", "en").unwrap();
    assert_eq!(setup.look_up("go").len(), 1);
    let other = setup.shelf.look_up("go", "fr", "pt-BR", |_| true);
    assert_eq!(other, []);
}
