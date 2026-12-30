//! The dictionary that is published, not a sample. Say where it is and run by hand:
//! `READYOMU_DICTIONARY=... cargo test -p readyomu --release --test dictionary_real -- --ignored --nocapture`

use std::{
    env, fs,
    path::{Path, PathBuf},
    time::Instant,
};

use readyomu_dictionary::word_key;
use readyomu_lib::dictionary::{Dictionaries, Shelved};
use rusqlite::Connection;

fn file() -> PathBuf {
    env::var_os("READYOMU_DICTIONARY")
        .expect("READYOMU_DICTIONARY says where the dictionary is")
        .into()
}

#[test]
#[ignore = "needs the published dictionary"]
fn every_key_is_the_one_the_app_looks_for() {
    let file = Connection::open(file()).unwrap();
    let mut query = file.prepare("SELECT word, key FROM entries").unwrap();
    let mut rows = query.query([]).unwrap();
    while let Some(row) = rows.next().unwrap() {
        let (word, key): (String, String) = (row.get(0).unwrap(), row.get(1).unwrap());
        assert_eq!(word_key(&word), Some(key), "{word}");
    }
}

#[test]
#[ignore = "needs the published dictionary"]
fn answers_fast() {
    let ours = Shelved {
        id: "en-pt".to_owned(),
        path: file(),
    };
    let shelf = Dictionaries::new("missing".into(), ours);
    for (word, base, text) in [
        ("went", Some("go"), "ir"),
        ("bank", None, "margem"),
        ("saw", Some("see"), "ver"),
        ("mice", Some("mouse"), "camundongo"),
        ("colours", Some("color"), "cor"),
        ("was", Some("be"), "estar"),
    ] {
        let started = Instant::now();
        let found = shelf.look_up(word, "en", "pt-BR", |_| true);
        println!("{word}: {:?}", started.elapsed());
        let answer = found.iter().find(|one| one.base.as_deref() == base);
        let mut senses = answer
            .unwrap()
            .entries
            .iter()
            .flat_map(|entry| &entry.senses);
        assert!(senses.any(|sense| sense.text == text), "{word}");
    }
}

/// `READYOMU_STARDICT` is the `.ifo` of a real one that explains English words.
#[test]
#[ignore = "needs a real StarDict dictionary"]
fn a_real_stardict_is_imported() {
    let ifo = env::var_os("READYOMU_STARDICT").expect("READYOMU_STARDICT says where it is");
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR")).join("dictionary-real");
    let _ = fs::remove_dir_all(&folder);
    let ours = Shelved {
        id: "en-pt".to_owned(),
        path: "missing".into(),
    };
    let shelf = Dictionaries::new(folder, ours);
    let started = Instant::now();
    shelf.import(Path::new(&ifo), "en", "pt").unwrap();
    println!("{:?} in {:?}", shelf.list(), started.elapsed());
    let found = shelf.look_up("house", "en", "pt", |_| true);
    let entry = &found[0].entries[0];
    println!("{:?} {}", entry.ipa, entry.note.as_deref().unwrap());
    assert!(!entry.note.as_deref().unwrap().contains('<'));
}
