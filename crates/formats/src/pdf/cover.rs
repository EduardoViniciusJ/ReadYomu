//! The cover: the first page rendered to a PNG.

use pdfium_render::prelude::{PdfDocument, PdfRenderConfig};
use readyomu_domain::{Cover, ImageKind};

/// Size of a library grid cover at 2x; a big page is scaled down to fit.
const MAX_WIDTH: i32 = 600;
const MAX_HEIGHT: i32 = 900;

/// `None` when the page cannot be drawn: the book is imported without a cover.
pub fn first_page(document: &PdfDocument) -> Option<Cover> {
    let page = document.pages().first().ok()?;
    let config = PdfRenderConfig::new()
        .set_maximum_width(MAX_WIDTH)
        .set_maximum_height(MAX_HEIGHT)
        .render_form_data(false);
    let bitmap = page.render_with_config(&config).ok()?;
    let width = u32::try_from(bitmap.width()).ok()?;
    let height = u32::try_from(bitmap.height()).ok()?;
    let bytes = encode_png(width, height, &bitmap.as_rgba_bytes())?;
    Some(Cover {
        kind: ImageKind::Png,
        bytes,
    })
}

fn encode_png(width: u32, height: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(rgba).ok()?;
    writer.finish().ok()?;
    Some(bytes)
}
