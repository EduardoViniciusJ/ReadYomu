//! The translation contract. Engines live in their own crates; this one knows none.

/// Why a translation could not be produced.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TranslationError {
    /// No engine handles this pair of languages.
    UnsupportedPair,
    /// The engine handles the pair but could not translate the text.
    EngineFailed,
}

/// One translation engine. Languages are BCP 47 tags, such as `en` or `pt-BR`.
pub trait Translator: Send + Sync {
    fn supports(&self, from: &str, to: &str) -> bool;
    fn translate(&self, text: &str, from: &str, to: &str) -> Result<String, TranslationError>;
}

/// The engines in order of preference.
pub struct Translators {
    engines: Vec<Box<dyn Translator>>,
}

impl Translators {
    pub fn new(engines: Vec<Box<dyn Translator>>) -> Self {
        Self { engines }
    }

    /// Uses the first engine that supports the pair. If it fails, no other is tried.
    pub fn translate(&self, text: &str, from: &str, to: &str) -> Result<String, TranslationError> {
        self.engines
            .iter()
            .find(|engine| engine.supports(from, to))
            .ok_or(TranslationError::UnsupportedPair)?
            .translate(text, from, to)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Supports only en->`target` and answers with a fixed result.
    struct Fake {
        target: &'static str,
        result: Result<&'static str, TranslationError>,
    }

    impl Translator for Fake {
        fn supports(&self, from: &str, to: &str) -> bool {
            from == "en" && to == self.target
        }

        fn translate(&self, _: &str, _: &str, _: &str) -> Result<String, TranslationError> {
            self.result.map(str::to_owned)
        }
    }

    fn engine(
        target: &'static str,
        result: Result<&'static str, TranslationError>,
    ) -> Box<dyn Translator> {
        Box::new(Fake { target, result })
    }

    #[test]
    fn uses_the_engine_that_supports_the_pair() {
        let translators = Translators::new(vec![engine("fr", Ok("Salut")), engine("pt", Ok("Oi"))]);
        assert_eq!(translators.translate("Hi", "en", "pt"), Ok("Oi".to_owned()));
    }

    #[test]
    fn the_first_of_several_supporting_engines_wins() {
        let translators = Translators::new(vec![engine("pt", Ok("Oi")), engine("pt", Ok("Olá"))]);
        assert_eq!(translators.translate("Hi", "en", "pt"), Ok("Oi".to_owned()));
    }

    #[test]
    fn a_pair_without_an_engine_is_unsupported() {
        let translators = Translators::new(vec![engine("pt", Ok("Oi"))]);
        assert_eq!(
            translators.translate("Hi", "en", "ja"),
            Err(TranslationError::UnsupportedPair)
        );
    }

    #[test]
    fn a_failure_does_not_fall_back_to_another_engine() {
        let failed = Err(TranslationError::EngineFailed);
        let translators = Translators::new(vec![engine("pt", failed), engine("pt", Ok("Oi"))]);
        assert_eq!(
            translators.translate("Hi", "en", "pt"),
            Err(TranslationError::EngineFailed)
        );
    }
}
