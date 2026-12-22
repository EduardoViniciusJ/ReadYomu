//! The parts of a book the AI reading tools work with (T35): chapters, slices of
//! a segment's text and how much of the book was read.
//!
//! Text places count UTF-16 units, like the reader. A PDF page has no unit inside
//! it, only a height (0 to 1000).

use crate::{BookFormat, Location, TocItem};

/// The bottom of a PDF page (see `Location`).
pub const PDF_PAGE_END: u32 = 1_000;
/// A PDF without a table of contents is read in chapters of this many pages.
pub const PDF_PAGES_PER_CHAPTER: u32 = 10;

/// The characters of `text` that lie whole between the units `from` and `to`.
pub fn slice_units(text: &str, from: usize, to: usize) -> &str {
    let (mut begin, mut end, mut unit) = (None, text.len(), 0);
    for (at, character) in text.char_indices() {
        if begin.is_none() && unit >= from {
            begin = Some(at);
        }
        unit += character.len_utf16();
        if unit > to {
            end = at;
            break;
        }
    }
    let begin = begin.unwrap_or(text.len());
    if begin >= end { "" } else { &text[begin..end] }
}

/// Part of the book before `at`, from 0 to 1. `lengths` has the size of each
/// segment: characters, or anything for a PDF, whose pages count the same.
pub fn read_fraction(format: BookFormat, at: Location, lengths: &[u64]) -> f64 {
    if lengths.is_empty() {
        return 0.0;
    }
    let (before, total) = if format == BookFormat::Pdf {
        let page = f64::from(at.offset.min(PDF_PAGE_END)) / f64::from(PDF_PAGE_END);
        (f64::from(at.segment) + page, lengths.len() as f64)
    } else {
        let before: u64 = lengths.iter().take(at.segment as usize).sum();
        let inside = lengths.get(at.segment as usize).copied().unwrap_or(0);
        let inside = u64::from(at.offset).min(inside);
        ((before + inside) as f64, lengths.iter().sum::<u64>() as f64)
    };
    if total <= 0.0 {
        return 0.0;
    }
    (before / total).clamp(0.0, 1.0)
}

/// A chapter the AI can ask for: the segments `first..end`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chapter {
    /// `None` for text before the first entry, or a book without a table of contents.
    pub title: Option<String>,
    pub first: u32,
    pub end: u32,
}

/// The chapters of a book with `segments` segments.
pub fn chapters(toc: &[TocItem], segments: u32, format: BookFormat) -> Vec<Chapter> {
    if segments == 0 {
        return Vec::new();
    }
    let starts = toc_starts(toc, segments);
    if starts.is_empty() {
        return without_toc(segments, format);
    }
    let mut found = Vec::new();
    if starts[0].0 > 0 {
        found.push((0, None));
    }
    found.extend(
        starts
            .into_iter()
            .map(|(first, title)| (first, Some(title))),
    );
    let ends: Vec<u32> = found.iter().skip(1).map(|(first, _)| *first).collect();
    let ends = ends.into_iter().chain([segments]);
    found
        .into_iter()
        .zip(ends)
        .map(|((first, title), end)| Chapter { title, first, end })
        .collect()
}

/// The top-level entries, in order, one per segment.
fn toc_starts(toc: &[TocItem], segments: u32) -> Vec<(u32, String)> {
    let Some(top) = toc.iter().map(|item| item.depth).min() else {
        return Vec::new();
    };
    let mut starts: Vec<(u32, String)> = Vec::new();
    for item in toc.iter().filter(|item| item.depth == top) {
        let after_last = starts.last().is_none_or(|(last, _)| item.segment > *last);
        if after_last && item.segment < segments {
            starts.push((item.segment, item.title.clone()));
        }
    }
    starts
}

fn without_toc(segments: u32, format: BookFormat) -> Vec<Chapter> {
    let size = match format {
        BookFormat::Epub => 1,
        BookFormat::Txt => segments,
        BookFormat::Pdf => PDF_PAGES_PER_CHAPTER,
    };
    (0..segments)
        .step_by(size as usize)
        .map(|first| Chapter {
            title: None,
            first,
            end: first.saturating_add(size).min(segments),
        })
        .collect()
}

/// The index of the chapter that holds `segment`.
pub fn chapter_of(chapters: &[Chapter], segment: u32) -> Option<usize> {
    chapters
        .iter()
        .position(|chapter| (chapter.first..chapter.end).contains(&segment))
}

/// The short line every answer starts with, in English for the AI. `progress`
/// and `read` go from 0 to 1.
pub fn context_line(progress: f64, read: f64) -> String {
    let percent = |part: f64| (part.clamp(0.0, 1.0) * 100.0).floor() as u32;
    format!(
        "The reader is at {}% of the book and has read up to {}%.",
        percent(progress),
        percent(read)
    )
}

#[cfg(test)]
mod tests;
