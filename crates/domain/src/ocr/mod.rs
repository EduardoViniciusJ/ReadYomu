//! Reading the text of a page that is only a picture (OCR): the contract of the engines
//! and the rules that do not depend on any of them.

mod language;
mod layout;
mod reading;

use std::io::{Read, Seek};

use serde::{Deserialize, Serialize};

use crate::FormatError;

pub use language::{ocr_language, stand_in_language};
pub use layout::placed;
pub use reading::{MAX_OCR_PAGE_CHARS, read_page};

/// Finds the text in a picture. An engine never uses the network.
pub trait OcrEngine: Send + Sync {
    /// Saved with each page: another engine reads the page again. Never rename one.
    fn name(&self) -> &'static str;

    /// Tags of the languages it can read now. Asked again each time: the user may add one.
    fn languages(&self) -> Vec<String>;

    /// `language` is one of `languages`.
    fn read(&self, image: &GrayImage, language: &str) -> Result<OcrReading, OcrError>;
}

/// Draws the pages of a file for the engine. Never changes the file.
pub trait Scans: Send + Sync {
    fn open<'a>(&'a self, file: Box<dyn ScanFile>) -> Result<Box<dyn ScanPages + 'a>, FormatError>;
}

/// A file read in parts, not whole in memory.
pub trait ScanFile: Read + Seek + Send {}
impl<T: Read + Seek + Send> ScanFile for T {}

pub trait ScanPages {
    /// The page upright, as the reader shows it.
    fn page(&mut self, index: u32) -> Result<GrayImage, FormatError>;
}

/// One byte per pixel, by rows, 0 is black.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GrayImage {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

/// What an engine found, in pixels of the image it got.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct OcrReading {
    /// How much the text is turned clockwise, in degrees. The boxes are the ones the words
    /// would have with the image straightened around its middle.
    pub angle: f64,
    pub lines: Vec<Vec<OcrWord>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct OcrWord {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// The text of a page and where each word is, in pixels of the upright page.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct OcrPage {
    pub width: u32,
    pub height: u32,
    /// How much the lines are turned clockwise, in degrees, from -180 to 180.
    pub angle: f64,
    pub lines: Vec<Vec<PlacedWord>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlacedWord {
    pub text: String,
    /// A space comes after it, in the same line.
    pub space: bool,
    /// Where its box starts: the corner at the top left of someone reading the line.
    pub x: f64,
    pub y: f64,
    /// Along the line.
    pub w: f64,
    /// Across the line, the same in all of it.
    pub h: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OcrError {
    /// This system has no engine.
    Unavailable,
    /// The engine cannot read this language.
    LanguageMissing,
    /// This page could not be read.
    Failed,
}

impl OcrError {
    /// Stable code the interface translates. Never rename one.
    pub const fn code(self) -> &'static str {
        match self {
            Self::Unavailable => "ocr_unavailable",
            Self::LanguageMissing => "ocr_language_missing",
            Self::Failed => "ocr_failed",
        }
    }
}

#[cfg(test)]
mod tests;
