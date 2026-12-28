//! The board as a file of the user. The window draws it; here it is checked and written.

use std::path::Path;

use readyomu_domain::ImageKind;

use crate::notes_export::book_file_name;
use crate::whole_file;

/// Bytes of an exported board.
pub const MAX_EXPORT_BYTES: usize = 100 * 1024 * 1024;

const NOT_EXPORTED: &str = "canvas_not_exported";
pub const TOO_LARGE: &str = "canvas_export_too_large";

/// Everything the app draws in an SVG (`frontend/src/canvas/export/svg.ts`).
const TAGS: &[&str] = &[
    "svg", "defs", "style", "marker", "clipPath", "g", "rect", "ellipse", "path", "text", "tspan",
    "image",
];

const ATTRIBUTES: &[&str] = &[
    "xmlns",
    "xml:space",
    "id",
    "viewBox",
    "width",
    "height",
    "x",
    "y",
    "cx",
    "cy",
    "rx",
    "ry",
    "d",
    "href",
    "preserveAspectRatio",
    "fill",
    "fill-opacity",
    "stroke",
    "stroke-width",
    "stroke-linecap",
    "stroke-linejoin",
    "opacity",
    "clip-path",
    "font-family",
    "font-size",
    "font-weight",
    "refX",
    "refY",
    "markerWidth",
    "markerHeight",
    "markerUnits",
    "marker-end",
    "orient",
];

const PICTURES: &[&str] = &[
    "data:image/png;base64,",
    "data:image/jpeg;base64,",
    "data:image/webp;base64,",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BoardFile {
    Png,
    Svg,
}

impl BoardFile {
    pub const fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Svg => "svg",
        }
    }

    /// Which one it is, by its content. An SVG may only have what the app draws: nothing
    /// that runs or that comes from somewhere else.
    pub fn read(bytes: &[u8]) -> Result<Self, &'static str> {
        if bytes.len() > MAX_EXPORT_BYTES {
            return Err(TOO_LARGE);
        }
        if ImageKind::sniff(bytes) == Some(ImageKind::Png) {
            return Ok(Self::Png);
        }
        let svg = std::str::from_utf8(bytes).map_err(|_| NOT_EXPORTED)?;
        let safe = svg.starts_with("<svg ") && is_safe(svg);
        safe.then_some(Self::Svg).ok_or(NOT_EXPORTED)
    }
}

/// Not a reader of any SVG: whatever is not written the way the app does is refused.
fn is_safe(svg: &str) -> bool {
    let mut pieces = svg.split('<').skip(1).peekable();
    while let Some(piece) = pieces.next() {
        let Some((tag, text)) = piece.split_once('>') else {
            return false;
        };
        if let Some(name) = tag.strip_prefix('/') {
            if !TAGS.contains(&name) {
                return false;
            }
            continue;
        }
        if tag == "style" {
            let closed = pieces
                .peek()
                .is_some_and(|next| next.starts_with("/style>"));
            if !closed || !has_only_fonts(text) {
                return false;
            }
            continue;
        }
        let tag = tag.strip_suffix('/').unwrap_or(tag);
        let (name, attributes) = tag.split_once(' ').unwrap_or((tag, ""));
        if name == "style" || !TAGS.contains(&name) || !attributes_are_safe(attributes) {
            return false;
        }
    }
    true
}

fn attributes_are_safe(mut left: &str) -> bool {
    while !left.trim_ascii().is_empty() {
        let Some((name, value)) = left.split_once("=\"") else {
            return false;
        };
        let Some((value, next)) = value.split_once('"') else {
            return false;
        };
        let name = name.trim_ascii();
        if !ATTRIBUTES.contains(&name) || !value_is_safe(name, value) {
            return false;
        }
        left = next;
    }
    true
}

/// Nothing escaped, and no address but a picture inside the file or a part of it.
fn value_is_safe(name: &str, value: &str) -> bool {
    if value.contains(['&', '\\']) {
        return false;
    }
    if name == "href" {
        return PICTURES.iter().any(|start| {
            let data = value.strip_prefix(start);
            data.is_some_and(is_base64)
        });
    }
    if !value.contains('(') {
        return true;
    }
    let part = value
        .strip_prefix("url(#")
        .and_then(|id| id.strip_suffix(')'));
    part.is_some_and(|id| id.bytes().all(|byte| byte.is_ascii_alphanumeric()))
}

/// The style is only the fonts, one after the other, which are inside the file.
fn has_only_fonts(css: &str) -> bool {
    let is_font = |rule: &str| {
        let (family, rest) = rule
            .strip_prefix("@font-face{font-family:\"")?
            .split_once("\";src:url(data:font/woff2;base64,")?;
        let (font, rest) = rest.split_once(')')?;
        let is_plain = |text: &str, others: &[u8]| {
            let mut bytes = text.bytes();
            bytes.all(|byte| byte.is_ascii_alphanumeric() || others.contains(&byte))
        };
        Some(is_plain(family, b" ") && is_base64(font) && is_plain(rest, b" :;,+-"))
    };
    let mut rules = css.split_inclusive('}');
    rules.all(|rule| rule.strip_suffix('}').and_then(is_font) == Some(true))
}

fn is_base64(text: &str) -> bool {
    text.bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || b"+/=".contains(&byte))
}

/// The name suggested to the user.
pub fn file_name(title: &str, file: BoardFile) -> String {
    book_file_name(title, "Canvas", file.extension())
}

/// The whole file or nothing.
pub fn write(path: &Path, bytes: &[u8]) -> Result<(), &'static str> {
    whole_file::write(path, bytes).map_err(|_| NOT_EXPORTED)
}
