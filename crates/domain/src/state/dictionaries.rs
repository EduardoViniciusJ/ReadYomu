//! Which dictionaries answer: all of them, but the ones the user turned off.

use std::collections::BTreeSet;

use super::AppState;
use crate::DomainError;

/// More than there can be: only a file edited by hand has as many.
const MAX_OFF: usize = 16;

/// In bytes.
const MAX_ID: usize = 40;

impl AppState {
    /// The same state with the saved choice, without what is no id.
    pub fn with_dictionaries_off(mut self, saved: BTreeSet<String>) -> Self {
        let ids = saved.into_iter().filter(|id| is_id(id));
        self.dictionaries_off = ids.take(MAX_OFF).collect();
        self
    }

    pub fn set_dictionary_enabled(&mut self, id: &str, enabled: bool) -> Result<(), DomainError> {
        if !is_id(id) {
            return Err(DomainError::InvalidValue);
        }
        if enabled != self.dictionaries_off.contains(id) {
            return Ok(());
        }
        self.advance()?;
        if enabled {
            self.dictionaries_off.remove(id);
        } else {
            self.dictionaries_off.insert(id.to_owned());
        }
        Ok(())
    }
}

/// Such as `en-pt` or the ones the app makes.
fn is_id(id: &str) -> bool {
    let letter = |byte: u8| byte.is_ascii_alphanumeric() || byte == b'-';
    matches!(id.len(), 1..=MAX_ID) && id.bytes().all(letter)
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use crate::{AppState, DomainError, PreferencesSection};

    fn off(state: &AppState) -> Vec<String> {
        state.snapshot().dictionaries_off.into_iter().collect()
    }

    #[test]
    fn a_dictionary_is_on_until_it_is_turned_off() {
        let mut state = AppState::default();
        assert!(off(&state).is_empty());
        state.set_dictionary_enabled("en-pt", true).unwrap();
        assert_eq!(state.revision(), 0);

        state.set_dictionary_enabled("en-pt", false).unwrap();
        state.set_dictionary_enabled("en-pt", false).unwrap();
        assert_eq!(off(&state), ["en-pt"]);
        assert_eq!(state.revision(), 1);

        state.set_dictionary_enabled("en-pt", true).unwrap();
        assert!(off(&state).is_empty());
        assert_eq!(state.revision(), 2);
    }

    #[test]
    fn what_is_no_id_is_refused() {
        let mut state = AppState::default();
        for id in ["", "../x", "a b", "é", &"a".repeat(41)] {
            let refused = state.set_dictionary_enabled(id, false);
            assert_eq!(refused, Err(DomainError::InvalidValue), "{id}");
        }
        assert_eq!(state.revision(), 0);
    }

    #[test]
    fn a_file_edited_by_hand_brings_only_ids_and_not_too_many() {
        let saved = ["en-pt", "../x", ""].map(str::to_owned);
        let state = AppState::default().with_dictionaries_off(saved.into());
        assert_eq!(off(&state), ["en-pt"]);
        let many: BTreeSet<_> = (0..100).map(|number| format!("x{number}")).collect();
        let state = AppState::default().with_dictionaries_off(many);
        assert_eq!(off(&state).len(), 16);
    }

    #[test]
    fn the_default_turns_all_on() {
        let saved = ["en-pt".to_owned()];
        let mut state = AppState::default().with_dictionaries_off(saved.into());
        state.restore(PreferencesSection::Translation).unwrap();
        assert!(off(&state).is_empty());
        assert_eq!(state.revision(), 1);
    }
}
