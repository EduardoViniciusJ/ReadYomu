//! The colors of the lines of an EPUB or TXT, which help the eye find the next one.

use serde::{Deserialize, Serialize};

use super::choice;
use crate::{Color, DomainError};

/// If a mode is ever taken out, its name must still be read, as `Off`: a name
/// refused here makes the app forget every preference in the file.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LineMode {
    #[default]
    Off,
    /// Each line goes from one color to another, and the next one starts where it ended.
    Gradient,
    /// Each whole line in one of the three colors of `line_trio`, in turns.
    Three,
}

/// Where the gradient goes from the color of the text. The interface has the colors.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LineGradient {
    #[default]
    Blue,
    Green,
    Purple,
    Earth,
    Teal,
}

/// Blue, earth and green.
pub(super) const DEFAULT_TRIO: [Color; 3] = [
    Color::new(0x1d, 0x4e, 0xd8),
    Color::new(0x9a, 0x34, 0x12),
    Color::new(0x15, 0x80, 0x3d),
];

/// `line_colors` is how the gradient was turned on before there were other modes.
pub(super) fn mode_from(
    mode: Option<String>,
    line_colors: Option<bool>,
) -> Result<LineMode, DomainError> {
    let before = match line_colors {
        Some(true) => LineMode::Gradient,
        _ => LineMode::Off,
    };
    choice(mode, before)
}

pub(super) fn trio_from(trio: Option<Vec<String>>) -> Result<[Color; 3], DomainError> {
    let Some(trio) = trio else {
        return Ok(DEFAULT_TRIO);
    };
    let colors: Option<Vec<Color>> = trio.iter().map(|text| Color::from_hex(text)).collect();
    colors
        .and_then(|colors| colors.try_into().ok())
        .ok_or(DomainError::InvalidReadingSettings)
}
