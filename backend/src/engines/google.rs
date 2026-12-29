use readyomu_domain::TranslatorId;
use readyomu_translation::{Request, TextKind, Translation};
use serde_json::Value;

use super::{
    Address, OnlineService, Refusal, google_senses, languages,
    online::{check_length, send, translation},
};

const PATH: &str = "/translate_a/single";

/// In bytes. The longest text accepted gets some kilobytes back.
const MAX_ANSWER: usize = 256 * 1024;

pub struct GoogleTranslator {
    address: Address,
}

impl GoogleTranslator {
    pub fn new(address: Address) -> Self {
        Self { address }
    }
}

impl OnlineService for GoogleTranslator {
    fn id(&self) -> TranslatorId {
        TranslatorId::Google
    }

    fn version(&self) -> &str {
        "1"
    }

    fn supports(&self, from: Option<&str>, to: &str) -> bool {
        languages::supports(from, to)
    }

    fn ask(&self, request: &Request) -> Result<Translation, Refusal> {
        check_length(request.text)?;
        let from = request.from.map_or("auto", code);
        let mut query = vec![
            ("client", "gtx"),
            ("sl", from),
            ("tl", code(request.to)),
            ("dt", "t"),
            ("q", request.text),
        ];
        let word = request.kind == TextKind::Word;
        if word {
            // The senses and how the word is read.
            query.splice(4..4, [("dt", "bd"), ("dt", "rm")]);
        }
        let answer = send(self.address.get(PATH, &query), MAX_ANSWER)?;
        let answer = serde_json::from_slice(&answer.body).map_err(|_| Refusal::Broken)?;
        let mut translation = read(&answer)?;
        if word {
            translation.senses = google_senses::read(&answer[1], request.text);
            translation.pronunciation = pronunciation(&answer, request.text);
        }
        Ok(translation)
    }
}

fn code(tag: &str) -> &str {
    languages::known(tag).unwrap_or(tag)
}

/// How `word` is read, in latin letters. Only of another writing: for a word in latin
/// letters the service spells the sounds its own way, which helps nobody.
fn pronunciation(answer: &Value, word: &str) -> Option<String> {
    // After the Latin blocks and the marks that go with them.
    let foreign = |c: char| c > '\u{02FF}' && !('\u{1E00}'..='\u{1EFF}').contains(&c);
    if !word.chars().any(|c| c.is_alphabetic() && foreign(c)) {
        return None;
    }
    // A piece without text holds it, the one of the original in the fourth place.
    let pieces = answer[0].as_array()?;
    let read = pieces.iter().filter(|piece| piece[0].is_null());
    read.filter_map(|piece| piece[3].as_str())
        .next()
        .map(str::to_owned)
}

/// The answer is a list: first the pieces of the translation, each with its original;
/// third, the language of the text.
fn read(answer: &Value) -> Result<Translation, Refusal> {
    let pieces = answer[0].as_array().ok_or(Refusal::Broken)?;
    let text: String = pieces
        .iter()
        .filter_map(|piece| piece[0].as_str())
        .collect();
    translation(&text, answer[2].as_str())
}
