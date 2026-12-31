mod archive;
mod drm;
mod files;
mod imprint;
mod opening;
mod package;
mod pages;
mod paths;
mod text;
mod toc;
mod xml;

use std::collections::HashMap;

use readyomu_domain::{
    BookFormat, Cover, ExtractedBook, FormatError, FormatReader, ImageKind, TextSegment, TocItem,
};

pub use files::EpubFiles;
pub use imprint::Imprint;

use archive::{Archive, MAX_XML_SIZE};
use package::{Item, Package};
use paths::{dir_of, resolve};

/// Covers larger than this are skipped, not refused.
const MAX_COVER_SIZE: u64 = 16 * 1024 * 1024;

/// EPUB 2 and 3. Reads the zip in memory and never writes any of it to disk.
pub struct EpubReader;

impl EpubReader {
    pub const MAX_FILE_SIZE: u64 = 512 * 1024 * 1024;
}

impl FormatReader for EpubReader {
    fn format(&self) -> BookFormat {
        BookFormat::Epub
    }

    fn extractor_version(&self) -> u32 {
        1
    }

    fn max_file_size(&self) -> u64 {
        Self::MAX_FILE_SIZE
    }

    /// By name: a `.epub` that is not a zip is refused by `read` as invalid.
    fn detect(&self, file_name: &str, _head: &[u8]) -> bool {
        crate::has_extension(file_name, "epub")
    }

    fn read(&self, bytes: &[u8]) -> Result<ExtractedBook, FormatError> {
        if bytes.len() as u64 > Self::MAX_FILE_SIZE {
            return Err(FormatError::FileTooLarge);
        }
        let mut archive = Archive::open(bytes)?;
        drm::check(&mut archive)?;
        let package = read_package(&mut archive)?;
        let segments = read_segments(&mut archive, &package)?;
        Ok(ExtractedBook {
            metadata: package.metadata.clone(),
            cover: read_cover(&mut archive, &package)?,
            toc: read_toc(&mut archive, &package, &segments)?,
            segments,
            page_count: None,
        })
    }
}

fn read_xml(archive: &mut Archive, path: &str) -> Result<Option<String>, FormatError> {
    Ok(archive
        .read(path, MAX_XML_SIZE)?
        .map(|bytes| xml::decode(&bytes)))
}

fn read_package(archive: &mut Archive) -> Result<Package, FormatError> {
    let container = read_xml(archive, "META-INF/container.xml")?;
    let opf_path = package::rootfile(&container.ok_or(FormatError::InvalidBook)?)?;
    let opf = read_xml(archive, &opf_path)?.ok_or(FormatError::InvalidBook)?;
    package::parse(&opf, &opf_path)
}

/// One segment per spine item, so segment `n` is the `n`-th chapter the reader
/// shows. A missing or damaged chapter is an empty segment; limits still refuse.
fn read_segments(
    archive: &mut Archive,
    package: &Package,
) -> Result<Vec<TextSegment>, FormatError> {
    let mut segments = Vec::with_capacity(package.spine.len());
    for id in &package.spine {
        let href = package.item(id).and_then(|item| item.path.clone());
        let text = match &href {
            Some(path) => match read_xml(archive, path) {
                Ok(xhtml) => xhtml.map(|xhtml| text::body_text(&xhtml)),
                Err(FormatError::InvalidBook) => None,
                Err(error) => return Err(error),
            },
            None => None,
        };
        segments.push(TextSegment {
            href,
            text: text.unwrap_or_default(),
            needs_ocr: false,
        });
    }
    Ok(segments)
}

/// EPUB 3 `cover-image`, then EPUB 2 `<meta name="cover">`, then an image whose
/// id or name says cover. Only JPEG, PNG, GIF or WebP, checked by the bytes.
fn read_cover(archive: &mut Archive, package: &Package) -> Result<Option<Cover>, FormatError> {
    let Some(path) = cover_item(package).and_then(|item| item.path.as_deref()) else {
        return Ok(None);
    };
    let bytes = match archive.read(path, MAX_COVER_SIZE) {
        Ok(bytes) => bytes,
        Err(FormatError::ArchiveLimitsExceeded | FormatError::InvalidBook) => None,
        Err(error) => return Err(error),
    };
    Ok(bytes.and_then(|bytes| {
        Some(Cover {
            kind: ImageKind::sniff(&bytes)?,
            bytes,
        })
    }))
}

fn cover_item(package: &Package) -> Option<&Item> {
    let is_image = |item: &&Item| item.media_type.starts_with("image/");
    let says_cover = |item: &&Item| {
        let name = format!("{} {:?}", item.id, item.path).to_lowercase();
        is_image(item) && name.contains("cover")
    };
    package
        .item_with_property("cover-image")
        .or_else(|| package.item(package.cover_id.as_deref()?).filter(is_image))
        .or_else(|| package.manifest.iter().find(says_cover))
}

/// The `nav` of EPUB 3, else the NCX. Links to files outside the spine are dropped.
fn read_toc(
    archive: &mut Archive,
    package: &Package,
    segments: &[TextSegment],
) -> Result<Vec<TocItem>, FormatError> {
    let mut by_path = HashMap::new();
    for (number, segment) in (0_u32..).zip(segments) {
        if let Some(href) = &segment.href {
            by_path.entry(href.as_str()).or_insert(number);
        }
    }
    let nav = package.item_with_property("nav");
    let ncx = ncx_item(package);
    for (item, parse) in [
        (nav, toc::nav_links as fn(&str) -> _),
        (ncx, toc::ncx_links),
    ] {
        let Some(path) = item.and_then(|item| item.path.as_deref()) else {
            continue;
        };
        let Some(document) = read_toc_file(archive, path)? else {
            continue;
        };
        let entries = toc_items(&parse(&document), dir_of(path), &by_path);
        if !entries.is_empty() {
            return Ok(entries);
        }
    }
    Ok(Vec::new())
}

/// The NCX of the package: the one the spine names, else the first of its type.
fn ncx_item(package: &Package) -> Option<&Item> {
    let ncx_type = "application/x-dtbncx+xml";
    let named = package.ncx.as_deref().and_then(|id| package.item(id));
    named.or_else(|| {
        let mut items = package.manifest.iter();
        items.find(|item| item.media_type == ncx_type)
    })
}

fn read_toc_file(archive: &mut Archive, path: &str) -> Result<Option<String>, FormatError> {
    match read_xml(archive, path) {
        Err(FormatError::InvalidBook) => Ok(None),
        other => other,
    }
}

fn toc_items(links: &[toc::Link], base: &str, by_path: &HashMap<&str, u32>) -> Vec<TocItem> {
    links
        .iter()
        .filter_map(|link| {
            let (path, fragment) = resolve(base, &link.href)?;
            Some(TocItem {
                depth: link.depth,
                title: link.title.clone(),
                segment: *by_path.get(path.as_str())?,
                fragment,
            })
        })
        .collect()
}
