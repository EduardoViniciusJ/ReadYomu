//! Looking up a word in the dictionaries of the computer.

mod common;

use std::{fs, path::PathBuf};

use common::{data_dir, dictionaries::dictionary};
use readyomu_dictionary::{Credit, WordSenses};
use readyomu_lib::dictionary::{Dictionaries, DictionaryFile, Shelved};

struct Setup {
    dir: PathBuf,
}

impl Setup {
    fn new(test: &str) -> Self {
        let dir = data_dir(test);
        fs::create_dir_all(&dir).unwrap();
        Self { dir }
    }

    fn ours(&self) -> PathBuf {
        self.dir.join("ours").join("dictionary.sqlite")
    }

    fn imported(&self, id: &str) -> PathBuf {
        self.dir.join("imported").join(format!("{id}.sqlite"))
    }

    fn shelf(&self) -> Dictionaries {
        let ours = Shelved {
            id: "en-pt".to_owned(),
            path: self.ours(),
        };
        Dictionaries::new(self.dir.join("imported"), ours)
    }

    fn look_up(&self, word: &str) -> Vec<WordSenses> {
        self.shelf().look_up(word, "en", "pt-BR", |_| true)
    }
}

/// The dictionary of most tests.
fn with_words(test: &str) -> Setup {
    let setup = Setup::new(test);
    dictionary(&setup.ours(), "Ours")
        .entry("go", "verb", &[["ir", "to move", ""]])
        .entry("go", "noun", &[["vez", "turn", ""]])
        .form("went", "go", "verb", false)
        .entry("saw", "noun", &[["serra", "tool", ""]])
        .entry("see", "verb", &[["ver", "", ""]])
        .form("saw", "see", "verb", false)
        .entry("book", "noun", &[["livro", "", ""]])
        .entry("bake", "verb", &[["assar", "", ""]])
        .form("book", "bake", "verb", true)
        .form("yode", "go", "verb", true);
    setup
}

type Summary<'a> = Vec<(Option<&'a str>, Vec<(&'a str, Vec<&'a str>)>)>;

/// Base, part of speech and texts of what was found.
fn summary(found: &[WordSenses]) -> Summary<'_> {
    let mut all = Vec::new();
    for one in found {
        let entries = one.entries.iter().map(|entry| {
            let texts = entry.senses.iter().map(|sense| sense.text.as_str());
            (entry.pos.as_deref().unwrap_or_default(), texts.collect())
        });
        all.push((one.base.as_deref(), entries.collect()));
    }
    all
}

#[test]
fn a_form_finds_its_base_in_the_right_part_of_speech() {
    let setup = with_words("dictionary-base");
    let found = setup.look_up("Went");
    assert_eq!(summary(&found), [(Some("go"), vec![("verb", vec!["ir"])])]);
    assert_eq!(found[0].word, "Went");
    assert_eq!(found[0].entries[0].ipa.as_deref(), Some("/x/"));
    assert_eq!(
        found[0].entries[0].senses[0].hint.as_deref(),
        Some("to move")
    );
}

#[test]
fn a_word_that_is_also_a_form_brings_both() {
    let setup = with_words("dictionary-both");
    let expected = [
        (None, vec![("noun", vec!["serra"])]),
        (Some("see"), vec![("verb", vec!["ver"])]),
    ];
    assert_eq!(summary(&setup.look_up("saw")), expected);
}

#[test]
fn a_rare_form_counts_only_when_there_is_nothing_else() {
    let setup = with_words("dictionary-rare");
    let book = [(None, vec![("noun", vec!["livro"])])];
    assert_eq!(summary(&setup.look_up("book")), book);
    let yode = [(Some("go"), vec![("verb", vec!["ir"])])];
    assert_eq!(summary(&setup.look_up("yode")), yode);
}

#[test]
fn a_word_that_is_not_there_finds_nothing() {
    let setup = with_words("dictionary-missing");
    for word in ["wug", "", "  ", "' OR 1=1 --", &"a".repeat(300)] {
        assert_eq!(setup.look_up(word), [], "{word}");
    }
    assert_eq!(setup.look_up("go").len(), 1);
}

#[test]
fn the_region_of_the_reader_comes_first_in_each_sense() {
    let setup = Setup::new("dictionary-region");
    dictionary(&setup.ours(), "Ours").entry(
        "mouse",
        "noun",
        &[
            ["rato", "device", "PT"],
            ["mouse", "device", "BR"],
            ["rato", "animal", ""],
            ["ratinho", "animal", "PT"],
            ["camundongo", "animal", "BR"],
        ],
    );
    let texts = |to: &str| {
        let found = setup.shelf().look_up("mouse", "en", to, |_| true);
        let senses = found
            .into_iter()
            .flat_map(|one| one.entries)
            .flat_map(|entry| entry.senses);
        senses.map(|sense| sense.text).collect::<Vec<_>>()
    };
    let brazil = ["mouse", "rato", "rato", "camundongo", "ratinho"];
    assert_eq!(texts("pt-BR"), brazil);
    assert_eq!(texts("pt"), brazil);
    assert_eq!(
        texts("pt-PT"),
        ["rato", "mouse", "rato", "ratinho", "camundongo"]
    );
}

#[test]
fn the_same_letters_come_before_another_case() {
    let setup = Setup::new("dictionary-case");
    dictionary(&setup.ours(), "Ours")
        .entry("Polish", "adj", &[["polonês", "", ""]])
        .entry("polish", "verb", &[["polir", "", ""]]);
    let first = |word: &str| setup.look_up(word)[0].entries[0].senses[0].text.clone();
    assert_eq!(first("polish"), "polir");
    assert_eq!(first("Polish"), "polonês");
}

#[test]
fn the_credit_leads_to_the_word() {
    let setup = Setup::new("dictionary-credit");
    dictionary(&setup.ours(), "Wiktionary")
        .info("license", "CC BY-SA 4.0")
        .info("url", "https://example.org/wiki/{word}#English")
        .entry("vis-à-vis", "prep", &[["cara a cara", "", ""]])
        .entry("give up", "verb", &[["desistir", "", ""]])
        .form("gave up", "give up", "verb", false);
    let credit = |word: &str| setup.look_up(word)[0].credit.clone();
    let expected = |url: &str| Credit {
        name: "Wiktionary".to_owned(),
        license: Some("CC BY-SA 4.0".to_owned()),
        url: Some(url.to_owned()),
    };
    assert_eq!(
        credit("vis-à-vis"),
        expected("https://example.org/wiki/vis-%C3%A0-vis#English")
    );
    assert_eq!(
        credit("gave up"),
        expected("https://example.org/wiki/give%20up#English")
    );
}

#[test]
fn imported_ones_come_first_and_a_broken_one_does_not_stop_the_others() {
    let setup = with_words("dictionary-order");
    let mine = |id: &str| dictionary(&setup.imported(id), id).entry("go", "", &[["andar", "", ""]]);
    mine("b");
    mine("a");
    fs::write(setup.imported("broken"), "not a dictionary").unwrap();
    fs::write(setup.imported("empty"), "").unwrap();
    fs::write(setup.dir.join("imported").join("c.sqlite.part"), "x").unwrap();
    let names = |found: Vec<WordSenses>| {
        found
            .into_iter()
            .map(|one| one.credit.name)
            .collect::<Vec<_>>()
    };
    assert_eq!(names(setup.look_up("go")), ["a", "b", "Ours"]);
    let shelf = setup.shelf();
    let some = shelf.look_up("go", "en", "pt", |id| id != "a" && id != "en-pt");
    assert_eq!(names(some), ["b"]);
}

#[test]
fn only_the_dictionaries_of_these_languages_answer() {
    let setup = with_words("dictionary-languages");
    let found = |from: &str, to: &str| setup.shelf().look_up("go", from, to, |_| true).len();
    assert_eq!(found("en-GB", "pt-PT"), 1);
    assert_eq!(found("EN", "PT"), 1);
    assert_eq!(found("es", "pt"), 0);
    assert_eq!(found("en", "es"), 0);
}

#[test]
fn a_dictionary_is_never_changed_or_made_by_opening() {
    let setup = with_words("dictionary-read-only");
    assert!(DictionaryFile::open(&setup.ours()).is_ok());
    let missing = setup.imported("missing");
    assert!(DictionaryFile::open(&missing).is_err());
    assert!(!missing.exists());
    let before = fs::read(setup.ours()).unwrap();
    setup.look_up("went");
    assert_eq!(fs::read(setup.ours()).unwrap(), before);
}
