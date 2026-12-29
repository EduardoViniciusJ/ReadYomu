//! The translation contract. Engines live in their own crates; this one knows none.

mod error;
mod order;

pub use readyomu_dictionary::WordSenses;
use readyomu_domain::TranslatorId;
use serde::{Deserialize, Serialize};

pub use error::TranslationError;

/// What the screen cut out of the book: always a single word or a single sentence.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextKind {
    Word,
    Sentence,
}

/// Which translators a request may reach.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scope {
    /// The chosen one and, if it is online and fails, the others.
    Chosen,
    /// Never the network, whatever the user chose: for text nobody pointed at.
    OfflineOnly,
}

/// Languages are BCP 47 tags, such as `en` or `pt-BR`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Request<'a> {
    pub text: &'a str,
    /// Empty when nobody knows: only a translator that detects it accepts.
    pub from: Option<&'a str>,
    pub to: &'a str,
    pub kind: TextKind,
}

/// What one translator answers. It can be saved and read back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Translation {
    pub text: String,
    /// Only of a word, and only from a translator that has them.
    pub senses: Option<WordSenses>,
    /// The language the translator found in the text.
    pub detected: Option<String>,
    /// How a word of another writing is read, in latin letters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pronunciation: Option<String>,
}

/// The translation and how it was reached.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Answer {
    pub translation: Translation,
    /// The language asked for or, without one, the detected.
    pub from: Option<String>,
    pub to: String,
    pub translator: TranslatorId,
    /// Who was tried before and failed, in order.
    pub skipped: Vec<Skipped>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Skipped {
    pub translator: TranslatorId,
    pub reason: TranslationError,
}

/// What to show next to the translator in the list. It never decides the order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TranslatorState {
    Ready,
    /// The offline package was not downloaded.
    NeedsModel,
    /// The app came without the offline engine.
    Unavailable,
    /// Online, waiting after being blocked or failing.
    Resting,
}

/// One translator.
pub trait Translator: Send + Sync {
    fn id(&self) -> TranslatorId;
    /// Changes when the same text may get another translation, so saved ones expire.
    fn version(&self) -> &str;
    fn state(&self) -> TranslatorState;
    fn supports(&self, from: Option<&str>, to: &str) -> bool;
    fn translate(&self, request: &Request) -> Result<Translation, TranslationError>;
}

/// The translators of the app, in any order.
pub struct Translators {
    engines: Vec<Box<dyn Translator>>,
}

impl Translators {
    pub fn new(engines: Vec<Box<dyn Translator>>) -> Self {
        Self { engines }
    }

    /// Tries the translators that may answer until one does. When all fail, the reason
    /// is the one of the first tried: the others only stood in for it.
    pub fn translate(
        &self,
        chosen: TranslatorId,
        scope: Scope,
        request: &Request,
    ) -> Result<Answer, TranslationError> {
        self.translate_while(chosen, scope, request, || true)
    }

    /// The same while `wanted`. Asked before each translator, so the text goes nowhere
    /// else once the user leaves this choice, and after the answer, which is dropped.
    pub fn translate_while(
        &self,
        chosen: TranslatorId,
        scope: Scope,
        request: &Request,
        wanted: impl Fn() -> bool,
    ) -> Result<Answer, TranslationError> {
        let mut skipped = Vec::new();
        for engine in self.able(chosen, scope, request) {
            if !wanted() {
                return Err(TranslationError::Outdated);
            }
            let translator = engine.id();
            match engine.translate(request) {
                Ok(_) if !wanted() => return Err(TranslationError::Outdated),
                Ok(translation) => {
                    return Ok(Answer {
                        from: request
                            .from
                            .map(str::to_owned)
                            .or_else(|| translation.detected.clone()),
                        translation,
                        to: request.to.to_owned(),
                        translator,
                        skipped,
                    });
                }
                Err(reason) => skipped.push(Skipped { translator, reason }),
            }
        }
        Err(skipped
            .first()
            .map_or(TranslationError::UnsupportedPair, |first| first.reason))
    }

    /// The translators, to show them in a list.
    pub fn iter(&self) -> impl Iterator<Item = &dyn Translator> {
        self.engines.iter().map(AsRef::as_ref)
    }

    /// The translators that may answer and accept the languages, in order.
    fn able(
        &self,
        chosen: TranslatorId,
        scope: Scope,
        request: &Request,
    ) -> impl Iterator<Item = &dyn Translator> {
        order::order_for(chosen, scope)
            .iter()
            .filter_map(|id| self.engines.iter().find(|engine| engine.id() == *id))
            .map(AsRef::as_ref)
            .filter(|engine| engine.supports(request.from, request.to))
    }
}
