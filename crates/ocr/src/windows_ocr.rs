//! `Windows.Media.Ocr`. The documentation asks for an app with package identity; it works
//! without one, which `tests/windows.rs` checks.

use readyomu_domain::{GrayImage, OcrError, OcrReading, OcrWord};
use windows::{
    Globalization::Language,
    Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
    Media::Ocr::{OcrEngine, OcrResult},
    Storage::Streams::DataWriter,
    core::{HSTRING, Result as WindowsResult},
};

pub fn languages() -> WindowsResult<Vec<String>> {
    let languages = OcrEngine::AvailableRecognizerLanguages()?;
    let tag = |language: Language| Ok(language.LanguageTag()?.to_string());
    languages.into_iter().map(tag).collect()
}

pub fn read(image: &GrayImage, language: &str) -> Result<OcrReading, OcrError> {
    let bitmap = bitmap(image)?;
    let engine = engine(language)?;
    let recognized = engine.RecognizeAsync(&bitmap).and_then(|task| task.join());
    let reading = recognized.and_then(|result| reading(&result));
    // Some versions of Windows keep the pixels until then.
    let _ = bitmap.Close();
    reading.map_err(|_| OcrError::Failed)
}

fn engine(language: &str) -> Result<OcrEngine, OcrError> {
    let language = Language::CreateLanguage(&HSTRING::from(language));
    let engine = language.and_then(|language| OcrEngine::TryCreateFromLanguage(&language));
    engine.map_err(|_| OcrError::LanguageMissing)
}

fn bitmap(image: &GrayImage) -> Result<SoftwareBitmap, OcrError> {
    let largest = OcrEngine::MaxImageDimension().map_err(|_| OcrError::Unavailable)?;
    let side = |side: u32| {
        let fits = (1..=largest).contains(&side);
        fits.then_some(side as i32).ok_or(OcrError::Failed)
    };
    let (width, height) = (side(image.width)?, side(image.height)?);
    if image.pixels.len() != image.width as usize * image.height as usize {
        return Err(OcrError::Failed);
    }
    let bitmap = || {
        let writer = DataWriter::new()?;
        writer.WriteBytes(&image.pixels)?;
        let buffer = writer.DetachBuffer()?;
        SoftwareBitmap::CreateCopyFromBuffer(&buffer, BitmapPixelFormat::Gray8, width, height)
    };
    bitmap().map_err(|_: windows::core::Error| OcrError::Failed)
}

fn reading(result: &OcrResult) -> WindowsResult<OcrReading> {
    // There is none when it found no lines.
    let angle = result.TextAngle().and_then(|angle| angle.Value());
    let mut lines = Vec::new();
    for line in result.Lines()? {
        let mut words = Vec::new();
        for word in line.Words()? {
            let place = word.BoundingRect()?;
            words.push(OcrWord {
                text: word.Text()?.to_string(),
                x: place.X.into(),
                y: place.Y.into(),
                w: place.Width.into(),
                h: place.Height.into(),
            });
        }
        lines.push(words);
    }
    Ok(OcrReading {
        angle: angle.unwrap_or(0.0),
        lines,
    })
}
