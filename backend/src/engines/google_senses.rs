use readyomu_dictionary::{Credit, Entry, Sense, WordSenses, word_key};
use serde_json::Value;

/// How many of the words that mean the same tell a sense from the others.
const HINT_WORDS: usize = 3;

/// The senses of `word`, one item for each part of speech: its name, the translations
/// alone, the translations with the English words they stand for, and the base form.
/// They are an extra: what is not understood is left out.
pub fn read(senses: &Value, word: &str) -> Option<WordSenses> {
    let parts = senses.as_array()?;
    let mut entries = Vec::new();
    let mut bases = Vec::new();
    for part in parts {
        let base = part[3].as_str().unwrap_or(word);
        let senses: Vec<_> = part[2]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|sense| read_sense(sense, [word, base]))
            .collect();
        if !senses.is_empty() {
            bases.push(base);
            entries.push(Entry {
                pos: part[0].as_str().map(short_name),
                ipa: None,
                senses,
                note: None,
            });
        }
    }
    let first = *bases.first()?;
    let another = bases.iter().all(|base| *base == first) && word_key(first) != word_key(word);
    Some(WordSenses {
        word: word.to_owned(),
        base: another.then(|| first.to_owned()),
        credit: Credit {
            name: "Google".to_owned(),
            license: None,
            url: None,
        },
        entries,
        chosen: None,
    })
}

fn read_sense(sense: &Value, known: [&str; 2]) -> Option<Sense> {
    let text = sense[0].as_str().filter(|text| !text.trim().is_empty())?;
    let same = sense[1].as_array().into_iter().flatten();
    let others: Vec<_> = same
        .filter_map(Value::as_str)
        .filter(|other| known.iter().all(|word| word_key(word) != word_key(other)))
        .take(HINT_WORDS)
        .collect();
    Some(Sense {
        text: text.to_owned(),
        hint: (!others.is_empty()).then(|| others.join(", ")),
        region: None,
    })
}

/// The names our dictionary uses.
fn short_name(pos: &str) -> String {
    match pos {
        "adjective" => "adj",
        "adverb" => "adv",
        "conjunction" => "conj",
        "interjection" => "intj",
        "preposition" => "prep",
        "pronoun" => "pron",
        other => other,
    }
    .to_owned()
}
