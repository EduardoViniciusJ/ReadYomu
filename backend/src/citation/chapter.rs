//! The chapter a passage is in. Several entries of the contents may point into one file: the
//! place each one starts tells them apart, and when it cannot, no chapter is named.

use super::{Point, Result, code};
use crate::store::{Book, Store, TocEntry};

pub(super) fn at(store: &Store, book: &Book, point: Point) -> Result<Option<String>> {
    let mut toc = store.content.toc(&book.id).map_err(code)?;
    toc.retain(|entry| !entry.title.trim().is_empty() && entry.segment <= point.segment);
    // From the file of the passage back to the one where a chapter is known to be open.
    while let Some(segment) = toc.iter().map(|entry| entry.segment).max() {
        let (here, before): (Vec<_>, Vec<_>) =
            toc.into_iter().partition(|entry| entry.segment == segment);
        // An earlier file with one entry: whatever its start, the passage is after it.
        if segment < point.segment && here.len() == 1 {
            return Ok(here.first().map(title));
        }
        let Some(starts) = starts(store, book, &here) else {
            return Ok(None);
        };
        let reached = |start: u32| segment < point.segment || start <= point.offset;
        let open: Vec<_> = starts
            .into_iter()
            .zip(&here)
            .filter(|(start, _)| reached(*start))
            .collect();
        if let Some(latest) = open.iter().map(|(start, _)| *start).max() {
            return Ok(innermost(&open, latest));
        }
        toc = before;
    }
    Ok(None)
}

/// Where each entry starts in its file; `None` if the place of any of them is unknown.
fn starts(store: &Store, book: &Book, entries: &[TocEntry]) -> Option<Vec<u32>> {
    let wanted: Vec<_> = entries
        .iter()
        .filter_map(|entry| Some((entry.segment, entry.fragment.as_deref()?)))
        .collect();
    let mut found = store.pages.anchors(book, &wanted).into_iter();
    entries
        .iter()
        .map(|entry| match entry.fragment {
            Some(_) => found.next().flatten(),
            None => Some(0),
        })
        .collect()
}

/// Of the entries that start at the same place, the one nested deepest; two side by side
/// cannot be told apart.
fn innermost(open: &[(u32, &TocEntry)], start: u32) -> Option<String> {
    let tied: Vec<_> = open.iter().filter(|(at, _)| *at == start).collect();
    let depth = tied.iter().map(|(_, entry)| entry.depth).max()?;
    let mut deepest = tied.iter().filter(|(_, entry)| entry.depth == depth);
    let (_, entry) = deepest.next()?;
    deepest.next().is_none().then(|| title(entry))
}

fn title(entry: &TocEntry) -> String {
    entry.title.trim().to_owned()
}
