//! A picture on the board of a book: pasted, chosen by the user or a page of a PDF.

use crate::{DomainError, ImageKind};

/// Bytes of one picture.
pub const MAX_CANVAS_IMAGE_BYTES: usize = 10 * 1024 * 1024;
/// Width times height: what a picture takes in memory does not show in its bytes.
pub const MAX_CANVAS_IMAGE_PIXELS: u64 = 40_000_000;
/// Pictures of one book.
pub const MAX_CANVAS_IMAGES: usize = 200;

/// What the first bytes of a picture say. Only the browser decodes the rest.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CanvasImage {
    pub kind: ImageKind,
    pub width: u32,
    pub height: u32,
}

impl CanvasImage {
    /// PNG, JPEG or WebP, by its content.
    pub fn read(bytes: &[u8]) -> Result<Self, DomainError> {
        if bytes.len() > MAX_CANVAS_IMAGE_BYTES {
            return Err(DomainError::ImageTooLarge);
        }
        let kind = ImageKind::sniff(bytes).ok_or(DomainError::InvalidImage)?;
        let size = match kind {
            ImageKind::Png => png_size(bytes),
            ImageKind::Jpeg => jpeg_size(bytes),
            ImageKind::Webp => webp_size(bytes),
            ImageKind::Gif => None,
        };
        let (width, height) = size
            .filter(|(width, height)| *width > 0 && *height > 0)
            .ok_or(DomainError::InvalidImage)?;
        if u64::from(width) * u64::from(height) > MAX_CANVAS_IMAGE_PIXELS {
            return Err(DomainError::ImageTooLarge);
        }
        Ok(Self {
            kind,
            width,
            height,
        })
    }
}

/// The first chunk has the size.
fn png_size(bytes: &[u8]) -> Option<(u32, u32)> {
    let header = bytes.get(8..)?.strip_prefix(b"\0\0\0\x0DIHDR")?;
    let (width, rest) = header.split_first_chunk()?;
    let (height, _) = rest.split_first_chunk()?;
    Some((u32::from_be_bytes(*width), u32::from_be_bytes(*height)))
}

/// Goes from segment to segment up to the one with the size. What is inside another,
/// like the small photo of a camera, is skipped.
fn jpeg_size(bytes: &[u8]) -> Option<(u32, u32)> {
    let mut left = bytes.get(2..)?;
    loop {
        // Any number of 0xFF may fill the space before a marker.
        let filled = left.strip_prefix(&[0xFF])?;
        let start = filled.iter().position(|byte| *byte != 0xFF)?;
        let (marker, rest) = filled[start..].split_first()?;
        let length = u16::from_be_bytes(*rest.first_chunk()?);
        let body = rest.get(2..usize::from(length))?;
        match marker {
            // Tables and extensions, among the markers of the sizes.
            0xC4 | 0xC8 | 0xCC => {}
            0xC0..=0xCF => {
                let [_, h1, h2, w1, w2] = *body.first_chunk()?;
                let side = |high, low| u32::from(u16::from_be_bytes([high, low]));
                return Some((side(w1, w2), side(h1, h2)));
            }
            // The picture starts, or ends, without having said its size.
            0xD9 | 0xDA => return None,
            _ => {}
        }
        left = &rest[usize::from(length)..];
    }
}

fn webp_size(bytes: &[u8]) -> Option<(u32, u32)> {
    let (chunk, rest) = bytes.get(12..)?.split_first_chunk::<4>()?;
    let body = rest.get(4..)?;
    match chunk {
        b"VP8 " => {
            let sides = body.get(3..)?.strip_prefix(&[0x9D, 0x01, 0x2A])?;
            let [w1, w2, h1, h2] = *sides.first_chunk()?;
            // The two highest bits are how to scale it.
            let side = |low, high| u32::from(u16::from_le_bytes([low, high]) & 0x3FFF);
            Some((side(w1, w2), side(h1, h2)))
        }
        b"VP8L" => {
            let bits = u32::from_le_bytes(*body.strip_prefix(&[0x2F])?.first_chunk()?);
            Some(((bits & 0x3FFF) + 1, (bits >> 14 & 0x3FFF) + 1))
        }
        b"VP8X" => {
            let [w1, w2, w3, h1, h2, h3] = *body.get(4..)?.first_chunk()?;
            let side = |bytes: [u8; 3]| {
                let [a, b, c] = bytes;
                u32::from_le_bytes([a, b, c, 0]) + 1
            };
            Some((side([w1, w2, w3]), side([h1, h2, h3])))
        }
        _ => None,
    }
}

/// Whether a book with this many pictures is still allowed.
pub fn check_canvas_images(count: usize) -> Result<(), DomainError> {
    let fits = count <= MAX_CANVAS_IMAGES;
    fits.then_some(()).ok_or(DomainError::CanvasImagesFull)
}

#[cfg(test)]
mod tests;
