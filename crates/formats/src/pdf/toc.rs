//! The table of contents from the PDF outlines (bookmarks).

use pdfium_render::prelude::{PdfBookmark, PdfDocument};
use readyomu_domain::TocItem;

/// Outlines can loop or nest without end in a hostile file.
const MAX_ITEMS: usize = 10_000;
const MAX_DEPTH: u32 = 32;
const MAX_TITLE_CHARS: usize = 500;

/// Items in reading order. One that points to no page of the book is dropped.
pub fn read(document: &PdfDocument, page_count: u32) -> Vec<TocItem> {
    let mut items = Vec::new();
    let mut visited = 0;
    let first = document.bookmarks().root();
    walk(first, 0, page_count, &mut items, &mut visited);
    items
}

fn walk(
    mut next: Option<PdfBookmark>,
    depth: u32,
    page_count: u32,
    items: &mut Vec<TocItem>,
    visited: &mut usize,
) {
    while let Some(bookmark) = next {
        *visited += 1;
        if *visited > MAX_ITEMS {
            return;
        }
        if let Some(item) = item(&bookmark, depth, page_count) {
            items.push(item);
        }
        if depth + 1 < MAX_DEPTH {
            walk(
                bookmark.first_child(),
                depth + 1,
                page_count,
                items,
                visited,
            );
        }
        next = bookmark.next_sibling();
    }
}

fn item(bookmark: &PdfBookmark, depth: u32, page_count: u32) -> Option<TocItem> {
    let page = bookmark.destination()?.page_index().ok()?;
    let segment = u32::try_from(page).ok()?;
    let title = bookmark.title()?;
    let title: String = title.trim().chars().take(MAX_TITLE_CHARS).collect();
    (segment < page_count && !title.is_empty()).then_some(TocItem {
        depth,
        title,
        segment,
        fragment: None,
    })
}
