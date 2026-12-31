//! The engines that read the text of a picture (`OcrEngine` from the domain).

#[cfg(windows)]
mod windows_ocr;

use readyomu_domain::{GrayImage, OcrEngine, OcrError, OcrReading};

/// The engine that comes with Windows, with the languages the user has there. On the other
/// systems it has no languages.
#[derive(Debug, Default)]
pub struct SystemOcr;

#[cfg(windows)]
impl OcrEngine for SystemOcr {
    fn name(&self) -> &'static str {
        "windows"
    }

    fn languages(&self) -> Vec<String> {
        windows_ocr::languages().unwrap_or_default()
    }

    fn read(&self, image: &GrayImage, language: &str) -> Result<OcrReading, OcrError> {
        windows_ocr::read(image, language)
    }
}

#[cfg(not(windows))]
impl OcrEngine for SystemOcr {
    fn name(&self) -> &'static str {
        "none"
    }

    fn languages(&self) -> Vec<String> {
        Vec::new()
    }

    fn read(&self, _: &GrayImage, _: &str) -> Result<OcrReading, OcrError> {
        Err(OcrError::Unavailable)
    }
}
