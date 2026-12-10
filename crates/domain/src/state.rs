use serde::Serialize;

use crate::DomainError;

/// Languages the interface is available in. The wire format is the language tag.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub enum UiLanguage {
    #[default]
    #[serde(rename = "pt-BR")]
    PtBr,
    #[serde(rename = "en")]
    En,
}

impl UiLanguage {
    /// Tags are matched exactly: `pt-br` is not `pt-BR`.
    pub fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "pt-BR" => Ok(Self::PtBr),
            "en" => Ok(Self::En),
            _ => Err(DomainError::UnsupportedLanguage),
        }
    }
}

/// Copy of the state sent to the interface, which only displays it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub revision: u32,
    pub ui_language: UiLanguage,
}

/// Single source of truth of the session. Every real change bumps `revision`.
#[derive(Debug, Default)]
pub struct AppState {
    revision: u32,
    ui_language: UiLanguage,
}

impl AppState {
    pub fn revision(&self) -> u32 {
        self.revision
    }

    pub fn snapshot(&self) -> AppSnapshot {
        AppSnapshot {
            revision: self.revision,
            ui_language: self.ui_language,
        }
    }

    pub fn set_ui_language(&mut self, language: UiLanguage) -> Result<(), DomainError> {
        if language != self.ui_language {
            self.advance()?;
            self.ui_language = language;
        }
        Ok(())
    }

    fn advance(&mut self) -> Result<(), DomainError> {
        self.revision = self
            .revision
            .checked_add(1)
            .ok_or(DomainError::RevisionExhausted)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_at_revision_zero_in_portuguese() {
        let snapshot = AppState::default().snapshot();
        assert_eq!(snapshot.revision, 0);
        assert_eq!(snapshot.ui_language, UiLanguage::PtBr);
    }

    #[test]
    fn changing_the_language_bumps_the_revision_by_one() {
        let mut state = AppState::default();
        state.set_ui_language(UiLanguage::En).unwrap();
        assert_eq!(state.revision(), 1);
        assert_eq!(state.snapshot().ui_language, UiLanguage::En);
    }

    #[test]
    fn repeating_the_language_keeps_the_revision() {
        let mut state = AppState::default();
        state.set_ui_language(UiLanguage::En).unwrap();
        state.set_ui_language(UiLanguage::En).unwrap();
        assert_eq!(state.revision(), 1);
    }

    #[test]
    fn exhausted_revision_is_an_error_and_changes_nothing() {
        let mut state = AppState {
            revision: u32::MAX,
            ui_language: UiLanguage::PtBr,
        };
        let before = state.snapshot();
        assert_eq!(
            state.set_ui_language(UiLanguage::En),
            Err(DomainError::RevisionExhausted)
        );
        assert_eq!(state.snapshot(), before);
    }

    #[test]
    fn language_tags_are_parsed_exactly() {
        assert_eq!(UiLanguage::from_tag("pt-BR"), Ok(UiLanguage::PtBr));
        assert_eq!(UiLanguage::from_tag("en"), Ok(UiLanguage::En));
        for tag in ["", "pt-br", "EN", "fr", " en"] {
            assert_eq!(
                UiLanguage::from_tag(tag),
                Err(DomainError::UnsupportedLanguage),
                "{tag:?}"
            );
        }
    }

    #[test]
    fn snapshot_wire_format_is_stable() {
        let json = serde_json::to_value(AppState::default().snapshot()).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "revision": 0, "uiLanguage": "pt-BR" })
        );
        assert_eq!(serde_json::to_value(UiLanguage::En).unwrap(), "en");
    }
}
