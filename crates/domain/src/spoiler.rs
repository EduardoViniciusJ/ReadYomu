//! No-spoiler mode (T35): what the AI may see of a book. With the mode on, nothing
//! after how far the user has read; the app applies it, the AI is only told.
//!
//! Text places count UTF-16 units, like the reader. A PDF page has no unit inside
//! it, only a height (0 to 1000): there the cut is an estimate, rounded so that it
//! stops early rather than late.

use crate::{BookFormat, HighlightAnchor, Location, TocItem};

/// The bottom of a PDF page (see `Location`).
pub const PDF_PAGE_END: u32 = 1_000;
/// A PDF without a table of contents is read in chapters of this many pages.
pub const PDF_PAGES_PER_CHAPTER: u32 = 10;

/// How far into a book the AI may see.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reach {
    limit: Option<Location>,
}

impl Reach {
    /// The mode is off.
    pub const fn everything() -> Self {
        Self { limit: None }
    }

    /// The mode is on and the user has read up to `reached`.
    pub const fn until(reached: Location) -> Self {
        Self {
            limit: Some(reached),
        }
    }

    pub const fn limit(self) -> Option<Location> {
        self.limit
    }

    pub fn allows(self, at: Location) -> bool {
        self.limit.is_none_or(|limit| at <= limit)
    }

    /// The part of the text of `segment` the AI may see.
    pub fn visible(self, format: BookFormat, segment: u32, text: &str) -> &str {
        let Some(limit) = self.limit else {
            return text;
        };
        match segment.cmp(&limit.segment) {
            std::cmp::Ordering::Less => text,
            std::cmp::Ordering::Greater => "",
            std::cmp::Ordering::Equal if format == BookFormat::Pdf => pdf_part(text, limit.offset),
            std::cmp::Ordering::Equal => slice_units(text, 0, limit.offset as usize),
        }
    }
}

/// The lines of a PDF page above `height`. The text does not say where each line
/// is, so the share of characters stands for the height, and the line it falls in
/// is left out.
fn pdf_part(text: &str, height: u32) -> &str {
    if height >= PDF_PAGE_END {
        return text;
    }
    let chars = text.chars().count() as u64;
    let share = chars * u64::from(height) / u64::from(PDF_PAGE_END);
    let cut = text
        .char_indices()
        .nth(share as usize)
        .map_or(text.len(), |(at, _)| at);
    text[..cut].rfind('\n').map_or("", |line| &text[..line])
}

/// UTF-16 units of `text`.
pub fn units(text: &str) -> usize {
    text.chars().map(char::len_utf16).sum()
}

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

/// Where a highlight ends, for the no-spoiler check. `text` is the raw text of
/// its segment, needed for an EPUB. `None`: the end is not known, and the caller
/// must treat it as after what was read.
pub fn highlight_end(
    format: BookFormat,
    start: Location,
    anchor: &HighlightAnchor,
    quote: &str,
    text: Option<&str>,
) -> Option<Location> {
    let at = |offset| Location {
        segment: start.segment,
        offset,
    };
    match (format, anchor) {
        (BookFormat::Pdf, HighlightAnchor::Pdf { parts }) => Some(match parts.last() {
            Some(last) => Location {
                segment: last.page,
                offset: bottom(&last.rects),
            },
            None => start,
        }),
        (_, HighlightAnchor::Txt { end, .. }) => Some(at(*end)),
        _ => {
            let end = quote_end(text?, start.offset as usize, quote)?;
            Some(at(u32::try_from(end).ok()?))
        }
    }
}

/// Where `quote` ends in `text`, in UTF-16 units, when it starts at the unit
/// `from`. The quote is the text as the reader shows it: a run of spaces and
/// breaks there may be any run in the book, or none between two blocks.
fn quote_end(text: &str, from: usize, quote: &str) -> Option<usize> {
    let begin = slice_units(text, from, usize::MAX);
    let skipped = units(text) - units(begin);
    let mut raw = begin.chars().peekable();
    let mut end = skipped;
    let mut read = skipped;
    for wanted in quote.chars() {
        while let Some(space) = raw.next_if(|c| c.is_whitespace()) {
            read += space.len_utf16();
        }
        if wanted.is_whitespace() {
            continue;
        }
        let found = raw.next()?;
        read += found.len_utf16();
        if found != wanted {
            return None;
        }
        end = read;
    }
    Some(end)
}

/// The lowest edge of the rectangles, rounded down the page; the whole page if none.
fn bottom(rects: &[crate::Rect]) -> u32 {
    let lowest = rects.iter().map(|rect| rect.y + rect.h).reduce(f64::max);
    let Some(lowest) = lowest else {
        return PDF_PAGE_END;
    };
    // A hair of tolerance, so 0.1 + 0.02 is 120 and not 121.
    let height = (lowest * f64::from(PDF_PAGE_END) - 1e-6).ceil();
    height.clamp(0.0, f64::from(PDF_PAGE_END)) as u32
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
pub fn context_line(progress: f64, read: f64, on: bool) -> String {
    let percent = |part: f64| (part.clamp(0.0, 1.0) * 100.0).floor() as u32;
    let place = format!(
        "The reader is at {}% of the book and has read up to {}%.",
        percent(progress),
        percent(read)
    );
    if on {
        format!(
            "{place} No-spoiler mode is ON: nothing after what they have read is shown \
             here; do not reveal or hint at what happens later in the book."
        )
    } else {
        format!("{place} No-spoiler mode is off.")
    }
}

#[cfg(test)]
mod tests;
