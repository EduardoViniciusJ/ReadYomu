//! How the reader shows a book, and how far the user has read.

use serde::{Deserialize, Serialize};

use crate::DomainError;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReadingFont {
    #[default]
    Serif,
    Sans,
}

/// Colors of the page, apart from the ones of the interface.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PageTheme {
    #[default]
    Light,
    Sepia,
    Dark,
}

/// The settings as the interface or the preferences file gives them, not checked.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReadingSettingsInput {
    pub font: String,
    pub font_size: i64,
    pub line_spacing: i64,
    pub column_width: i64,
    pub page_theme: String,
    pub pdf_zoom: i64,
}

/// Always within the limits: the only ways in are `default` and `try_from`.
/// The zoom is for PDFs; everything else, for EPUB and TXT.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", try_from = "ReadingSettingsInput")]
pub struct ReadingSettings {
    font: ReadingFont,
    /// CSS pixels.
    font_size: u16,
    /// Percent of the font size.
    line_spacing: u16,
    /// CSS pixels.
    column_width: u16,
    page_theme: PageTheme,
    /// Percent.
    pdf_zoom: u16,
}

impl Default for ReadingSettings {
    fn default() -> Self {
        Self {
            font: ReadingFont::Serif,
            font_size: 18,
            line_spacing: 160,
            column_width: 680,
            page_theme: PageTheme::Light,
            pdf_zoom: 100,
        }
    }
}

impl TryFrom<ReadingSettingsInput> for ReadingSettings {
    type Error = DomainError;

    fn try_from(_input: ReadingSettingsInput) -> Result<Self, DomainError> {
        Ok(Self::default())
    }
}

#[cfg(test)]
mod tests;
