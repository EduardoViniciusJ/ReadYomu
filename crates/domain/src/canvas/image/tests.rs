use super::*;

const INVALID: Result<CanvasImage, DomainError> = Err(DomainError::InvalidImage);
const TOO_LARGE: Result<CanvasImage, DomainError> = Err(DomainError::ImageTooLarge);

fn png(width: u32, height: u32) -> Vec<u8> {
    let mut bytes = b"\x89PNG\r\n\x1A\n\0\0\0\x0DIHDR".to_vec();
    bytes.extend(width.to_be_bytes());
    bytes.extend(height.to_be_bytes());
    bytes
}

/// A JPEG segment: its marker, its length and what it holds.
fn segment(marker: u8, body: &[u8]) -> Vec<u8> {
    let length = u16::try_from(body.len() + 2).unwrap();
    [&[0xFF, marker], &length.to_be_bytes()[..], body].concat()
}

/// The segment with the size, whatever the way the picture is compressed.
fn frame(marker: u8, width: u16, height: u16) -> Vec<u8> {
    let size = [height.to_be_bytes(), width.to_be_bytes()].concat();
    segment(marker, &[&[8], &size[..], &[1, 1, 0x11, 0]].concat())
}

fn jpeg(segments: &[Vec<u8>]) -> Vec<u8> {
    [vec![0xFF, 0xD8], segments.concat()].concat()
}

fn webp(chunk: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let size = u32::try_from(body.len()).unwrap().to_le_bytes();
    let file = (12 + u32::try_from(body.len()).unwrap()).to_le_bytes();
    [b"RIFF", &file[..], b"WEBP", chunk, &size, body].concat()
}

/// The three ways a WebP says its size.
fn webps(width: u16, height: u16) -> [Vec<u8>; 3] {
    let sides = [width.to_le_bytes(), height.to_le_bytes()].concat();
    let lossy = [&[0x10, 0, 0, 0x9D, 0x01, 0x2A], &sides[..]].concat();
    let (w, h) = (u32::from(width) - 1, u32::from(height) - 1);
    let lossless = [&[0x2F], &(w | (h << 14)).to_le_bytes()[..]].concat();
    let three = |side: u32| side.to_le_bytes()[..3].to_vec();
    let extended = [vec![0; 4], three(w), three(h)].concat();
    [
        webp(b"VP8 ", &lossy),
        webp(b"VP8L", &lossless),
        webp(b"VP8X", &extended),
    ]
}

fn read(bytes: &[u8]) -> (ImageKind, u32, u32) {
    let image = CanvasImage::read(bytes).expect("a picture");
    (image.kind, image.width, image.height)
}

#[test]
fn the_size_of_each_kind_is_read_from_its_first_bytes() {
    assert_eq!(read(&png(640, 480)), (ImageKind::Png, 640, 480));
    let photo = jpeg(&[segment(0xE0, b"JFIF\0"), frame(0xC0, 640, 480)]);
    assert_eq!(read(&photo), (ImageKind::Jpeg, 640, 480));
    for bytes in webps(640, 480) {
        assert_eq!(read(&bytes), (ImageKind::Webp, 640, 480));
    }
}

#[test]
fn a_webp_uses_only_the_bits_of_the_size() {
    // The two highest bits of each side are how to scale it.
    let sides = [
        (640_u16 | 0x4000).to_le_bytes(),
        (480_u16 | 0x8000).to_le_bytes(),
    ]
    .concat();
    let scaled = [&[0x10, 0, 0, 0x9D, 0x01, 0x2A], &sides[..]].concat();
    assert_eq!(read(&webp(b"VP8 ", &scaled)).1, 640);
    assert_eq!(read(&webp(b"VP8 ", &scaled)).2, 480);
    // Here the bit after the sides says there is transparency.
    let bits = 639_u32 | (479 << 14) | (1 << 28);
    let clear = [&[0x2F], &bits.to_le_bytes()[..]].concat();
    assert_eq!(read(&webp(b"VP8L", &clear)), (ImageKind::Webp, 640, 480));
}

#[test]
fn a_photo_may_have_a_smaller_one_and_other_data_before_its_size() {
    // The small photo of a camera, with a size of its own, inside the metadata.
    let small = jpeg(&[frame(0xC0, 160, 120)]);
    let camera = [&b"Exif\0\0"[..], &small].concat();
    let photo = jpeg(&[
        segment(0xE1, &camera),
        // Tables, whose markers are among the ones of the sizes.
        segment(0xC4, &[0; 20]),
        segment(0xCC, &[0; 4]),
        // Filling before a marker is allowed.
        vec![0xFF, 0xFF],
        frame(0xC2, 4000, 3000),
    ]);
    assert_eq!(read(&photo), (ImageKind::Jpeg, 4000, 3000));
}

#[test]
fn a_picture_cut_before_its_size_is_refused() {
    let photo = jpeg(&[segment(0xE0, b"JFIF\0"), frame(0xC0, 640, 480)]);
    // Up to the sides; what comes after them in the segment tells nothing.
    let photo = &photo[..photo.len() - 4];
    let [lossy, lossless, extended] = webps(640, 480);
    let whole = [&png(640, 480)[..], photo, &lossy, &lossless, &extended];
    for bytes in whole {
        for end in 0..bytes.len() {
            let cut = CanvasImage::read(&bytes[..end]);
            assert_eq!(cut, INVALID, "{end} of {:?}", ImageKind::sniff(bytes));
        }
    }
}

#[test]
fn a_header_that_lies_is_refused() {
    let mut other_first_chunk = png(640, 480);
    other_first_chunk[12..16].copy_from_slice(b"IDAT");
    let mut no_start_code = webps(640, 480)[0].clone();
    no_start_code[23] = 0;
    let mut no_signature = webps(640, 480)[1].clone();
    no_signature[20] = 0;
    for bad in [
        png(0, 480),
        png(640, 0),
        other_first_chunk,
        jpeg(&[frame(0xC0, 0, 480)]),
        jpeg(&[frame(0xC0, 640, 0)]),
        // The picture starts without having said its size.
        jpeg(&[segment(0xDA, &[0; 6]), frame(0xC0, 640, 480)]),
        // Lengths that lead nowhere, or back to the same place.
        jpeg(&[vec![0xFF, 0xE0, 0, 0], frame(0xC0, 640, 480)]),
        jpeg(&[vec![0xFF, 0xE0, 0, 1], frame(0xC0, 640, 480)]),
        jpeg(&[vec![0xFF, 0xE0, 0xFF, 0xFF], frame(0xC0, 640, 480)]),
        jpeg(&[b"no marker".to_vec(), frame(0xC0, 640, 480)]),
        no_start_code,
        no_signature,
        webp(b"ANIM", &[0; 10]),
    ] {
        assert_eq!(CanvasImage::read(&bad), INVALID, "{bad:02X?}");
    }
}

#[test]
fn only_png_jpeg_and_webp_are_pictures() {
    for bad in [
        &b""[..],
        b"GIF89a\x80\x02\xE0\x01\0\0\0",
        b"<svg xmlns='http://www.w3.org/2000/svg' width='640' height='480'/>",
        b"<html><script>alert(1)</script></html>",
        b"%PDF-1.7",
        b"BM\0\0\0\0\0\0\0\0",
        b"image.png",
    ] {
        let shown = String::from_utf8_lossy(bad);
        assert_eq!(CanvasImage::read(bad), INVALID, "{shown}");
    }
}

#[test]
fn a_picture_has_a_limit_of_bytes() {
    let mut bytes = png(640, 480);
    bytes.resize(MAX_CANVAS_IMAGE_BYTES, 0);
    assert_eq!(read(&bytes), (ImageKind::Png, 640, 480));
    bytes.push(0);
    assert_eq!(CanvasImage::read(&bytes), TOO_LARGE);
}

#[test]
fn a_picture_has_a_limit_of_pixels() {
    assert_eq!(read(&png(8_000, 5_000)), (ImageKind::Png, 8_000, 5_000));
    assert_eq!(read(&png(1, 40_000_000)).2, 40_000_000);
    for (width, height) in [(8_001, 5_000), (40_000_001, 1), (u32::MAX, u32::MAX)] {
        let result = CanvasImage::read(&png(width, height));
        assert_eq!(result, TOO_LARGE, "{width} {height}");
    }
}

#[test]
fn a_book_has_a_limit_of_pictures() {
    assert_eq!(check_canvas_images(0), Ok(()));
    assert_eq!(check_canvas_images(MAX_CANVAS_IMAGES), Ok(()));
    let full = Err(DomainError::CanvasImagesFull);
    assert_eq!(check_canvas_images(MAX_CANVAS_IMAGES + 1), full);
}

#[test]
fn the_codes_are_stable() {
    assert_eq!(DomainError::InvalidImage.code(), "invalid_image");
    assert_eq!(DomainError::ImageTooLarge.code(), "image_too_large");
    assert_eq!(DomainError::CanvasImagesFull.code(), "canvas_images_full");
}
