//! "Restore default": one section of the settings at a time.

use super::AppState;
use crate::{DomainError, PreferencesSection};

impl AppState {
    /// Brings back the defaults of what one section of the settings shows, as
    /// one change. Nothing changes when they are already the defaults.
    pub fn restore(&mut self, section: PreferencesSection) -> Result<(), DomainError> {
        let mut next = self.clone();
        next.reset(section);
        if next != *self {
            next.advance()?;
            *self = next;
        }
        Ok(())
    }

    fn reset(&mut self, section: PreferencesSection) {
        let fresh = Self::default();
        match section {
            PreferencesSection::General => {
                self.ui_language = fresh.ui_language;
                self.check_updates = fresh.check_updates;
                self.daily_goal_minutes = fresh.daily_goal_minutes;
            }
            PreferencesSection::Appearance => {
                self.ui_theme = fresh.ui_theme;
                self.ui_scale = fresh.ui_scale;
            }
            PreferencesSection::Reading => {
                self.reading_settings = self.reading_settings.restored();
                self.comfort = fresh.comfort;
            }
            PreferencesSection::Voice => self.speech = fresh.speech,
            PreferencesSection::Translation => {
                self.translation = self.translation.clone().restored();
                self.dictionaries_off = fresh.dictionaries_off;
            }
            PreferencesSection::Ai => self.terminal_font_size = fresh.terminal_font_size,
        }
    }
}
