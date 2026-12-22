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
    /// The color in `custom_color`.
    Custom,
}

impl PageTheme {
    fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "light" => Ok(Self::Light),
            "sepia" => Ok(Self::Sepia),
            "dark" => Ok(Self::Dark),
            "custom" => Ok(Self::Custom),
            _ => Err(DomainError::InvalidReadingSettings),
        }
    }
}

/// How many columns of text a page of EPUB or TXT shows.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Columns {
    #[default]
    One,
    Two,
    /// Two when the window is wide enough.
    Auto,
}

impl Columns {
    fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "one" => Ok(Self::One),
            "two" => Ok(Self::Two),
            "auto" => Ok(Self::Auto),
            _ => Err(DomainError::InvalidReadingSettings),
        }
    }
}

/// A color as `#rrggbb`, always in small letters. It ends up in a style sheet,
/// so nothing else gets through.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Color([u8; 3]);

impl Color {
    fn from_hex(text: &str) -> Result<Self, DomainError> {
        let digits = text
            .strip_prefix('#')
            .filter(|digits| {
                digits.len() == 6 && digits.bytes().all(|byte| byte.is_ascii_hexdigit())
            })
            .ok_or(DomainError::InvalidReadingSettings)?;
        let channel = |at: usize| u8::from_str_radix(&digits[at..at + 2], 16);
        match (channel(0), channel(2), channel(4)) {
            (Ok(red), Ok(green), Ok(blue)) => Ok(Self([red, green, blue])),
            _ => Err(DomainError::InvalidReadingSettings),
        }
    }
}

impl Serialize for Color {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let [red, green, blue] = self.0;
        serializer.serialize_str(&format!("#{red:02x}{green:02x}{blue:02x}"))
    }
}

/// A soft blue: the first custom color, before the user picks one.
const DEFAULT_CUSTOM_COLOR: Color = Color([0xdb, 0xe7, 0xf0]);

/// CSS pixels.
const DEFAULT_SIDE_PANEL_WIDTH: u16 = 360;

/// The settings as the interface or the preferences file gives them, not checked.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReadingSettingsInput {
    pub font: String,
    pub font_size: i64,
    pub line_spacing: i64,
    pub column_width: i64,
    pub page_theme: String,
    /// Missing in settings saved before it existed.
    #[serde(default)]
    pub custom_color: Option<String>,
    /// Missing in settings saved before it existed.
    #[serde(default)]
    pub columns: Option<String>,
    /// Missing in settings saved before it existed.
    #[serde(default)]
    pub side_panel_width: Option<i64>,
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
    /// Kept while another theme is chosen.
    custom_color: Color,
    columns: Columns,
    /// CSS pixels, of the panel beside the book.
    side_panel_width: u16,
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
            custom_color: DEFAULT_CUSTOM_COLOR,
            columns: Columns::One,
            side_panel_width: DEFAULT_SIDE_PANEL_WIDTH,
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
            custom_color: match input.custom_color {
                Some(text) => Color::from_hex(&text)?,
                None => DEFAULT_CUSTOM_COLOR,
            },
            columns: match input.columns {
                Some(tag) => Columns::from_tag(&tag)?,
                None => Columns::One,
            },
            side_panel_width: match input.side_panel_width {
                Some(width) => within(width, 280, 2000)?,
                None => DEFAULT_SIDE_PANEL_WIDTH,
            },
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
