//! The pages the publisher printed: the `page-list` of the EPUB 3 `nav` or the `pageList`
//! of the NCX, each page placed where it starts in the text of the chapters.

use std::collections::{HashMap, HashSet};

use readyomu_domain::{FormatError, Location, PageMark};

use super::{
    archive::MAX_XML_SIZE,
    ncx_item, package,
    paths::{dir_of, resolve},
    text::{Start, body_text_with_starts},
    toc, xml,
};

/// Decompressed bytes of the book files read for the pages, in all. A hostile book
/// cannot make the app read gigabytes to name a page.
const MAX_READ_TOTAL: u64 = 256 * 1024 * 1024;

/// One entry of the book, or `None` if it has no such entry.
pub type ReadEntry<'a> = dyn FnMut(&str) -> Result<Option<Vec<u8>>, FormatError> + 'a;

/// Spaces skipped after a page mark: enough for any real page break, and it keeps a file
/// made only of spaces and thousands of marks from costing a scan of the file for each.
const MAX_SPACES: usize = 1024;

/// A page of the list that points into a chapter of the book.
struct Target {
    label: String,
    segment: u32,
    path: String,
    fragment: Option<String>,
}

pub fn marks(read: &mut ReadEntry) -> Result<Vec<PageMark>, FormatError> {
    let (mut files, package) = open(read)?;
    let targets = targets(&mut files, &package)?;
    let starts = starts_of(&mut files, &targets)?;
    Ok(targets.iter().map(|target| mark(target, &starts)).collect())
}

/// Where each element named by `(segment, id)` starts in the text of its chapter, in the
/// order asked; `None` for one the book does not have.
pub fn anchors(
    read: &mut ReadEntry,
    wanted: &[(u32, &str)],
) -> Result<Vec<Option<u32>>, FormatError> {
    let (mut files, package) = open(read)?;
    let path = |segment: u32| {
        let id = package.spine.get(usize::try_from(segment).ok()?)?;
        package.item(id)?.path.clone()
    };
    let targets: Vec<Option<Target>> = wanted
        .iter()
        .map(|&(segment, id)| {
            Some(Target {
                label: String::new(),
                segment,
                path: path(segment)?,
                fragment: Some(id.to_owned()),
            })
        })
        .collect();
    let starts = starts_of(&mut files, targets.iter().flatten())?;
    let offset = |target: &Target| {
        let (_, found) = starts.get(target.path.as_str())?;
        found.get(target.fragment.as_deref()?)?;
        Some(mark(target, &starts).at.offset)
    };
    Ok(targets
        .iter()
        .map(|target| target.as_ref().and_then(offset))
        .collect())
}

/// The package document of the book.
pub fn package_of(read: &mut ReadEntry) -> Result<package::Package, FormatError> {
    open(read).map(|(_, package)| package)
}

fn open<'a, 'b>(
    read: &'a mut ReadEntry<'b>,
) -> Result<(Files<'a, 'b>, package::Package), FormatError> {
    let mut files = Files {
        read,
        left: MAX_READ_TOTAL,
    };
    let container = files.xml("META-INF/container.xml")?;
    let opf_path = package::rootfile(&container.ok_or(FormatError::InvalidBook)?)?;
    let opf = files.xml(&opf_path)?.ok_or(FormatError::InvalidBook)?;
    let package = package::parse(&opf, &opf_path)?;
    Ok((files, package))
}

fn starts_of<'a>(
    files: &mut Files,
    targets: impl IntoIterator<Item = &'a Target>,
) -> Result<Starts<'a>, FormatError> {
    let wanted = ids_by_path(targets);
    let mut starts = HashMap::new();
    for (path, ids) in wanted {
        let Some(xhtml) = files.xml(path)? else {
            continue;
        };
        let (text, found) = body_text_with_starts(&xhtml, &ids);
        starts.insert(path, (text, found));
    }
    Ok(starts)
}

/// The pages of the list that land in a chapter, in the order of the list.
fn targets(files: &mut Files, package: &package::Package) -> Result<Vec<Target>, FormatError> {
    let mut by_path = HashMap::new();
    for (number, id) in (0_u32..).zip(&package.spine) {
        if let Some(path) = package.item(id).and_then(|item| item.path.as_deref()) {
            by_path.entry(path).or_insert(number);
        }
    }
    let nav = package.item_with_property("nav");
    let ncx = ncx_item(package);
    let sources = [
        (nav, toc::page_nav_links as fn(&str) -> _),
        (ncx, toc::ncx_page_links),
    ];
    for (item, parse) in sources {
        let Some(path) = item.and_then(|item| item.path.as_deref()) else {
            continue;
        };
        let Some(document) = files.xml(path)? else {
            continue;
        };
        let links = parse(&document);
        let targets: Vec<Target> = links
            .into_iter()
            .filter_map(|link| {
                let (target, fragment) = resolve(dir_of(path), &link.href)?;
                Some(Target {
                    label: link.title,
                    segment: *by_path.get(target.as_str())?,
                    path: target,
                    fragment,
                })
            })
            .collect();
        if !targets.is_empty() {
            return Ok(targets);
        }
    }
    Ok(Vec::new())
}

fn ids_by_path<'a>(
    targets: impl IntoIterator<Item = &'a Target>,
) -> HashMap<&'a str, HashSet<&'a str>> {
    let mut wanted: HashMap<&str, HashSet<&str>> = HashMap::new();
    for target in targets {
        let ids = wanted.entry(target.path.as_str()).or_default();
        ids.extend(target.fragment.as_deref());
    }
    wanted
}

type Starts<'a> = HashMap<&'a str, (String, HashMap<String, Start>)>;

/// Where the page starts: the element it points to, or the start of the chapter, and then
/// the text after the spaces, where the reader puts a page marked just before a heading.
fn mark(target: &Target, starts: &Starts) -> PageMark {
    let found = starts.get(target.path.as_str());
    let start = found
        .and_then(|(_, found)| found.get(target.fragment.as_deref()?))
        .copied()
        .unwrap_or(Start { byte: 0, unit: 0 });
    let spaces = found.map_or(0, |(text, _)| {
        let rest = text.get(start.byte..).unwrap_or_default();
        let spaces = rest.chars().take_while(|c| c.is_whitespace());
        spaces.take(MAX_SPACES).map(char::len_utf16).sum()
    });
    PageMark {
        label: target.label.clone(),
        at: Location {
            segment: target.segment,
            offset: u32::try_from(start.unit + spaces).unwrap_or(u32::MAX),
        },
    }
}

struct Files<'a, 'b> {
    read: &'a mut ReadEntry<'b>,
    left: u64,
}

impl Files<'_, '_> {
    /// The text file, decoded; `None` if the book has no such entry.
    fn xml(&mut self, path: &str) -> Result<Option<String>, FormatError> {
        let Some(bytes) = (self.read)(path)? else {
            return Ok(None);
        };
        let size = bytes.len() as u64;
        if size > MAX_XML_SIZE || size > self.left {
            return Err(FormatError::ArchiveLimitsExceeded);
        }
        self.left -= size;
        Ok(Some(xml::decode(&bytes)))
    }
}
