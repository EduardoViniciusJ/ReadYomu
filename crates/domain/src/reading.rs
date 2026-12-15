//! How the reader shows a book, and how far the user has read.

use serde::{Deserialize, Serialize};

use crate::{BookFormat, DomainError, Location};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReadingFont {
    #[default]
    Serif,
    Sans,
}

impl ReadingFont {
    fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "serif" => Ok(Self::Serif),
            "sans" => Ok(Self::Sans),
            _ => Err(DomainError::InvalidReadingSettings),
        }
    }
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

impl PageTheme {
    fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "light" => Ok(Self::Light),
            "sepia" => Ok(Self::Sepia),
            "dark" => Ok(Self::Dark),
            _ => Err(DomainError::InvalidReadingSettings),
        }
    }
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

    fn try_from(input: ReadingSettingsInput) -> Result<Self, DomainError> {
        Ok(Self {
            font: ReadingFont::from_tag(&input.font)?,
            font_size: within(input.font_size, 14, 32)?,
            line_spacing: within(input.line_spacing, 120, 220)?,
            column_width: within(input.column_width, 480, 960)?,
            page_theme: PageTheme::from_tag(&input.page_theme)?,
            pdf_zoom: within(input.pdf_zoom, 50, 400)?,
        })
    }
}

fn within(value: i64, least: u16, most: u16) -> Result<u16, DomainError> {
    u16::try_from(value)
        .ok()
        .filter(|value| (least..=most).contains(value))
        .ok_or(DomainError::InvalidReadingSettings)
}

/// How the reader got to a place.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Arrival {
    /// Turning pages, scrolling or opening the book.
    Reading,
    /// Table of contents, search, "go to", bookmark or link.
    Jump,
}

impl Arrival {
    pub fn from_tag(tag: &str) -> Option<Self> {
        match tag {
            "reading" => Some(Self::Reading),
            "jump" => Some(Self::Jump),
            _ => None,
        }
    }
}

/// What is on screen now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Visible {
    pub start: Location,
    pub end: Location,
    pub arrival: Arrival,
}

/// Where the reading was before, as saved.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Progress {
    pub position: Location,
    /// How far the user has read: nothing after it may be revealed.
    pub reached: Location,
}

/// PDF pages past the limit that one scroll may skip. More than that is dragging
/// the scroll bar, not reading.
const MAX_SKIPPED_PAGES: u32 = 2;

/// How far the user has read now, or `None` if this place does not count (T08).
/// It counts when the user got here by reading, from a place already read: after
/// a jump, nothing counts until they are back in what they have read.
pub fn reached(before: Option<Progress>, now: Visible, format: BookFormat) -> Option<Location> {
    if now.arrival == Arrival::Jump {
        return None;
    }
    let in_sequence = before.is_none_or(|before| {
        let skipped = now.start.segment.saturating_sub(before.reached.segment);
        let dragged = format == BookFormat::Pdf && skipped > MAX_SKIPPED_PAGES;
        before.position <= before.reached && !dragged
    });
    in_sequence.then_some(now.end)
}

#[cfg(test)]
mod tests;
