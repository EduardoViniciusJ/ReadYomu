//! Size of the interface, letter of the terminal and the sections of the settings.

use serde::{Deserialize, Serialize};

use crate::DomainError;

/// Percent: menus and screens, never the letter of the book.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "i64", into = "u16")]
pub struct UiScale(u16);

impl Default for UiScale {
    fn default() -> Self {
        Self(100)
    }
}

impl From<UiScale> for u16 {
    fn from(scale: UiScale) -> Self {
        scale.0
    }
}

impl TryFrom<i64> for UiScale {
    type Error = DomainError;

    fn try_from(percent: i64) -> Result<Self, DomainError> {
        match percent {
            90 => Ok(Self(90)),
            100 => Ok(Self(100)),
            110 => Ok(Self(110)),
            125 => Ok(Self(125)),
            150 => Ok(Self(150)),
            _ => Err(DomainError::InvalidUiScale),
        }
    }
}

/// CSS pixels, of the letter of the terminal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "i64", into = "u16")]
pub struct TerminalFontSize(u16);

impl Default for TerminalFontSize {
    fn default() -> Self {
        Self(13)
    }
}

impl From<TerminalFontSize> for u16 {
    fn from(size: TerminalFontSize) -> Self {
        size.0
    }
}

impl TryFrom<i64> for TerminalFontSize {
    type Error = DomainError;

    fn try_from(size: i64) -> Result<Self, DomainError> {
        u16::try_from(size)
            .ok()
            .filter(|size| (10..=20).contains(size))
            .map(Self)
            .ok_or(DomainError::InvalidTerminalFontSize)
    }
}

/// A section of the settings screen that can go back to its defaults.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PreferencesSection {
    General,
    Appearance,
    Reading,
    Voice,
    Translation,
    Ai,
}

impl PreferencesSection {
    /// Tags are matched exactly.
    pub fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "general" => Ok(Self::General),
            "appearance" => Ok(Self::Appearance),
            "reading" => Ok(Self::Reading),
            "voice" => Ok(Self::Voice),
            "translation" => Ok(Self::Translation),
            "ai" => Ok(Self::Ai),
            _ => Err(DomainError::UnknownSettingsSection),
        }
    }
}

#[cfg(test)]
mod tests;
