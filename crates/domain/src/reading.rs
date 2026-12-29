//! How the reader shows a book, and how far the user has read.

use serde::de::value::{Error as ValueError, StringDeserializer};
use serde::de::{DeserializeOwned, IntoDeserializer};
use serde::{Deserialize, Serialize};

use crate::{BookFormat, Color, DomainError, Location};

mod lines;
mod restore;

pub use lines::{LineGradient, LineMode};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReadingFont {
    #[default]
    Serif,
    Sans,
    /// The one the publisher chose.
    Book,
}

impl ReadingFont {
    fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "serif" => Ok(Self::Serif),
            "sans" => Ok(Self::Sans),
            "book" => Ok(Self::Book),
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
    Gray,
    Dark,
    /// Pure black and white.
    Contrast,
    /// The color in `custom_color`.
    Custom,
}

impl PageTheme {
    fn from_tag(tag: &str) -> Result<Self, DomainError> {
        match tag {
            "light" => Ok(Self::Light),
            "sepia" => Ok(Self::Sepia),
            "gray" => Ok(Self::Gray),
            "dark" => Ok(Self::Dark),
            "contrast" => Ok(Self::Contrast),
            "custom" => Ok(Self::Custom),
            _ => Err(DomainError::InvalidReadingSettings),
        }
    }
}

/// How many columns of text a page of EPUB or TXT shows, or how many pages of a
/// PDF go side by side.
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

/// How the reader moves through the book.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Flow {
    /// One screen at a time.
    Pages,
    Scroll,
}

/// What decides the size of the pages of a PDF.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PdfFit {
    /// The whole page fits the window.
    #[default]
    Page,
    Width,
    /// The percentage in `pdf_zoom`.
    Zoom,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PdfTheme {
    #[default]
    Light,
    /// The colors of the page inverted.
    Dark,
}

/// A soft blue: the first custom color, before the user picks one.
const DEFAULT_CUSTOM_COLOR: Color = Color::new(0xdb, 0xe7, 0xf0);

/// CSS pixels.
const DEFAULT_SIDE_PANEL_WIDTH: u16 = 360;

const DEFAULT_FONT_WEIGHT: u16 = 400;

/// CSS pixels.
const DEFAULT_PAGE_MARGIN: u16 = 48;
const MAX_PAGE_MARGIN: u16 = 120;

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
    // From here to the zoom, all missing in settings saved before they existed.
    #[serde(default)]
    pub font_weight: Option<i64>,
    #[serde(default)]
    pub page_margin: Option<i64>,
    #[serde(default)]
    pub text_flow: Option<String>,
    #[serde(default)]
    pub click_to_turn: Option<bool>,
    #[serde(default)]
    pub pdf_fit: Option<String>,
    #[serde(default)]
    pub pdf_pages: Option<String>,
    #[serde(default)]
    pub pdf_flow: Option<String>,
    #[serde(default)]
    pub pdf_theme: Option<String>,
    #[serde(default)]
    pub pdf_keep_images: Option<bool>,
    pub pdf_zoom: i64,
    /// Missing in settings saved before it existed.
    #[serde(default)]
    pub speed_reading_wpm: Option<i64>,
    /// Only read, never saved: the gradient before there were other modes.
    #[serde(default)]
    pub line_colors: Option<bool>,
    // The next three are missing in settings saved before they existed.
    #[serde(default)]
    pub line_mode: Option<String>,
    #[serde(default)]
    pub line_gradient: Option<String>,
    #[serde(default)]
    pub line_trio: Option<Vec<String>>,
    /// Missing in settings saved before it existed.
    #[serde(default)]
    pub bars_always_visible: Option<bool>,
}

/// Always within the limits: the only ways in are `default` and `try_from`.
/// What starts with `pdf` is for PDFs; `click_to_turn`, the bars and the side
/// panel, for every book; everything else, for EPUB and TXT.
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
    /// As CSS counts it: 400 is normal, 700 is bold.
    font_weight: u16,
    /// CSS pixels, on each side of the text.
    page_margin: u16,
    text_flow: Flow,
    /// A click near the left or right edge turns the page.
    click_to_turn: bool,
    pdf_fit: PdfFit,
    pdf_pages: Columns,
    pdf_flow: Flow,
    pdf_theme: PdfTheme,
    /// The dark theme leaves the images as they are.
    pdf_keep_images: bool,
    /// Percent.
    pdf_zoom: u16,
    /// Words per minute, one at a time, without counting the pauses.
    speed_reading_wpm: u16,
    line_mode: LineMode,
    /// Kept while another mode is chosen.
    line_gradient: LineGradient,
    /// In the order they take turns. Kept while another mode is chosen.
    line_trio: [Color; 3],
    /// The bars of the reader stay instead of coming and going over the book.
    bars_always_visible: bool,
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
            font_weight: DEFAULT_FONT_WEIGHT,
            page_margin: DEFAULT_PAGE_MARGIN,
            text_flow: Flow::Pages,
            click_to_turn: true,
            pdf_fit: PdfFit::Page,
            pdf_pages: Columns::Auto,
            pdf_flow: Flow::Scroll,
            pdf_theme: PdfTheme::Light,
            pdf_keep_images: true,
            pdf_zoom: 100,
            speed_reading_wpm: 250,
            line_mode: LineMode::Off,
            line_gradient: LineGradient::Blue,
            line_trio: lines::DEFAULT_TRIO,
            bars_always_visible: false,
        }
    }
}

impl TryFrom<ReadingSettingsInput> for ReadingSettings {
    type Error = DomainError;

    fn try_from(input: ReadingSettingsInput) -> Result<Self, DomainError> {
        let default = Self::default();
        Ok(Self {
            font: ReadingFont::from_tag(&input.font)?,
            font_size: within(input.font_size, 14, 32)?,
            line_spacing: within(input.line_spacing, 120, 220)?,
            column_width: within(input.column_width, 480, 960)?,
            page_theme: PageTheme::from_tag(&input.page_theme)?,
            custom_color: match input.custom_color {
                Some(text) => Color::from_hex(&text).ok_or(DomainError::InvalidReadingSettings)?,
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
            font_weight: match input.font_weight {
                Some(weight) => within(weight, 400, 700)?,
                None => default.font_weight,
            },
            page_margin: match input.page_margin {
                Some(margin) => within(margin, 0, MAX_PAGE_MARGIN)?,
                None => default.page_margin,
            },
            text_flow: choice(input.text_flow, default.text_flow)?,
            click_to_turn: input.click_to_turn.unwrap_or(default.click_to_turn),
            pdf_fit: choice(input.pdf_fit, default.pdf_fit)?,
            pdf_pages: choice(input.pdf_pages, default.pdf_pages)?,
            pdf_flow: choice(input.pdf_flow, default.pdf_flow)?,
            pdf_theme: choice(input.pdf_theme, default.pdf_theme)?,
            pdf_keep_images: input.pdf_keep_images.unwrap_or(default.pdf_keep_images),
            pdf_zoom: within(input.pdf_zoom, 50, 400)?,
            speed_reading_wpm: match input.speed_reading_wpm {
                Some(speed) => within(speed, 100, 600)?,
                None => default.speed_reading_wpm,
            },
            line_mode: lines::mode_from(input.line_mode, input.line_colors)?,
            line_gradient: choice(input.line_gradient, default.line_gradient)?,
            line_trio: lines::trio_from(input.line_trio)?,
            bars_always_visible: input
                .bars_always_visible
                .unwrap_or(default.bars_always_visible),
        })
    }
}

/// The choice with this name, as serde writes it.
fn choice<T: DeserializeOwned>(name: Option<String>, default: T) -> Result<T, DomainError> {
    let Some(name) = name else {
        return Ok(default);
    };
    let name: StringDeserializer<ValueError> = name.into_deserializer();
    T::deserialize(name).map_err(|_| DomainError::InvalidReadingSettings)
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
