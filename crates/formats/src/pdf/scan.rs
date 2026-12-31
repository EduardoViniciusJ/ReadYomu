//! Drawing the pages of a scanned PDF for the OCR.

use std::{path::PathBuf, sync::OnceLock};

use pdfium_render::prelude::{PdfBitmapFormat, PdfDocument, PdfRenderConfig, Pdfium};
use readyomu_domain::{FormatError, GrayImage, ScanFile, ScanPages, Scans};

use super::{bind, load_error};

/// Pixels of the longer side of a page. More does not read better and is slower.
const LONG_SIDE: f32 = 2_200.0;

/// Of each pixel that PDFium draws.
const BYTES: usize = 4;

pub struct PdfScans {
    library_dir: PathBuf,
    pdfium: OnceLock<Pdfium>,
}

impl PdfScans {
    /// `library_dir` is the one of `PdfReader`. PDFium is only loaded with the first file.
    pub fn new(library_dir: PathBuf) -> Self {
        Self {
            library_dir,
            pdfium: OnceLock::new(),
        }
    }

    fn pdfium(&self) -> Result<&Pdfium, FormatError> {
        if let Some(pdfium) = self.pdfium.get() {
            return Ok(pdfium);
        }
        let pdfium = bind(&self.library_dir)?;
        Ok(self.pdfium.get_or_init(|| pdfium))
    }
}

impl Scans for PdfScans {
    fn open<'a>(&'a self, file: Box<dyn ScanFile>) -> Result<Box<dyn ScanPages + 'a>, FormatError> {
        let document = self.pdfium()?.load_pdf_from_reader(file, None);
        Ok(Box::new(PdfPages(document.map_err(load_error)?)))
    }
}

struct PdfPages<'a>(PdfDocument<'a>);

impl ScanPages for PdfPages<'_> {
    fn page(&mut self, index: u32) -> Result<GrayImage, FormatError> {
        let invalid = |_| FormatError::InvalidBook;
        let index = i32::try_from(index).map_err(|_| FormatError::InvalidBook)?;
        let page = self.0.pages().get(index).map_err(invalid)?;
        let size = picture_size(page.width().value, page.height().value);
        let (width, height) = size.ok_or(FormatError::InvalidBook)?;
        let config = PdfRenderConfig::new()
            .set_target_size(width, height)
            .set_maximum_width(width)
            .set_maximum_height(height)
            // Its own gray format comes out white.
            .set_format(PdfBitmapFormat::BGRx)
            .use_grayscale_rendering(true)
            .limit_render_image_cache_size(true)
            .render_form_data(false);
        let bitmap = page
            .render_with_config(&config)
            .map_err(|_| FormatError::InvalidBook)?;
        let (width, height) = (bitmap.width(), bitmap.height());
        packed(width, height, &bitmap.as_raw_bytes()).ok_or(FormatError::InvalidBook)
    }
}

/// The page with its longer side at `LONG_SIDE` and the other at one pixel at least. `None`
/// for a size that is not one: it comes from the file.
fn picture_size(width: f32, height: f32) -> Option<(i32, i32)> {
    let long = width.max(height);
    if !long.is_finite() || width <= 0.0 || height <= 0.0 {
        return None;
    }
    let pixels = |side: f32| (side / long * LONG_SIDE).round().clamp(1.0, LONG_SIDE) as i32;
    Some((pixels(width), pixels(height)))
}

/// One byte of each pixel: drawn in gray, its colors are all the same.
fn packed(width: i32, height: i32, bytes: &[u8]) -> Option<GrayImage> {
    let (width, height) = (u32::try_from(width).ok()?, u32::try_from(height).ok()?);
    let (columns, rows) = (width as usize, height as usize);
    // A row may have something more at its end.
    let stride = bytes.len().checked_div(rows)?;
    if columns == 0 || stride < columns * BYTES {
        return None;
    }
    let mut pixels = Vec::with_capacity(columns * rows);
    for row in bytes.chunks_exact(stride).take(rows) {
        pixels.extend(row.iter().step_by(BYTES).take(columns));
    }
    Some(GrayImage {
        width,
        height,
        pixels,
    })
}
