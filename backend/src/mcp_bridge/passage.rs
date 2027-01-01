//! `highlight_passage` (T67), and the passage a card of the canvas leads to (T40): the
//! app finds it in the text of the open book, the window says where it is on the page, and
//! only a checked place is saved.

use std::{
    collections::HashMap,
    ops::Range,
    sync::{
        Mutex, MutexGuard, PoisonError,
        mpsc::{Receiver, SyncSender, sync_channel},
    },
    time::{Duration, Instant},
};

use readyomu_domain::{
    BookFormat, DomainError, HighlightColor, Location, MAX_CONTEXT_UNITS, MAX_HIGHLIGHT_PAGES,
    MAX_QUOTE_UNITS, PassageQuery, PassageSearch, TextSpan, is_space, same_letters, same_text,
    slice_units,
};
use serde_json::{Value, json};

use super::context::{Answer, NO_BOOK_OPEN, Reading, content};
use super::reading::CHAPTER_NOT_FOUND;
use super::scanned;
use super::writing::{ANOTHER_BOOK_OPEN, check_book, check_text};
use crate::annotations::{self, HighlightPlace, parse_color};
use crate::current_book::CurrentBook;
use crate::store::{AiHighlight, Passage, StoreError, new_id};

const NOT_FOUND: &str = "passage_not_found";
const OCCURRENCE_NOT_FOUND: &str = "occurrence_not_found";
/// The passage is in two files of an EPUB: a highlight has one place.
const CROSSES_PARTS: &str = "passage_crosses_parts";
/// The PDF has no such page, or the book is not a PDF: its pages are estimated.
const PAGE_NOT_FOUND: &str = "page_not_found";
/// The window did not find the passage, or found another one.
const NOT_PLACED: &str = "passage_not_placed";
const NOT_RESPONDING: &str = "reader_not_responding";
/// Other passages wait for their places.
const BUSY: &str = "reader_busy";
/// The pages of the book are fixed, and the reader draws no highlights on them.
pub const NOT_HIGHLIGHTABLE: &str = "book_not_highlightable";
/// What the window answers in such a book, instead of a place.
const FIXED_LAYOUT: &str = "fixed_layout";

/// From the start of the call, with all the app does before asking the window. Shorter
/// than the sidecar waits for the app (15 s), so that the AI does not hear of a failure
/// when the highlight is still to be saved.
pub const WAIT: Duration = Duration::from_secs(10);
/// Passages that wait for their places at the same time; more are refused at once. The
/// window looks for one at a time, and each call holds a connection of the channel.
const MAX_WAITING: usize = 2;
/// Places listed when a text is repeated.
const MAX_LISTED: usize = 10;
/// Characters around each of them.
const AROUND_CHARS: usize = 40;
/// Characters of each of them.
const LISTED_CHARS: usize = 100;

/// What the app asked the window and still waits for.
#[derive(Default)]
pub struct PassageRequests(Mutex<HashMap<String, SyncSender<Option<Value>>>>);

impl PassageRequests {
    /// Takes the answer to a request; `false` when nobody waits for it.
    pub fn answer(&self, id: &str, place: Option<Value>) -> bool {
        let waiting = self.lock().remove(id);
        waiting.is_some_and(|waiting| waiting.send(place).is_ok())
    }

    fn open(&self) -> Answer<(String, Receiver<Option<Value>>)> {
        let mut waiting = self.lock();
        if waiting.len() >= MAX_WAITING {
            return Err(BUSY);
        }
        let (sender, receiver) = sync_channel(1);
        let id = new_id();
        waiting.insert(id.clone(), sender);
        Ok((id, receiver))
    }

    fn wait(
        &self,
        id: &str,
        receiver: &Receiver<Option<Value>>,
        left: Duration,
    ) -> Answer<Option<Value>> {
        if let Ok(place) = receiver.recv_timeout(left) {
            return Ok(place);
        }
        match self.lock().remove(id) {
            Some(_) => Err(NOT_RESPONDING),
            // The answer was taken at the last moment.
            None => receiver.recv().map_err(|_| NOT_RESPONDING),
        }
    }

    /// A plain map: a panic while holding it leaves nothing half done.
    fn lock(&self) -> MutexGuard<'_, HashMap<String, SyncSender<Option<Value>>>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// How to ask the window where a passage is.
pub struct Window<'a> {
    pub requests: &'a PassageRequests,
    /// Sends it a request.
    pub ask: &'a dyn Fn(Value),
    /// When the call gives up.
    pub deadline: Instant,
}

/// The arguments of the tool, but for the book.
#[derive(Default)]
pub struct Wanted {
    pub text: Option<String>,
    pub until: Option<String>,
    pub chapter: Option<u32>,
    pub page: Option<u32>,
    pub occurrence: Option<u32>,
    pub color: Option<String>,
    pub note: Option<String>,
}

/// What came of looking for a passage.
pub enum Located {
    /// Checked, in the open book.
    At(Box<Passage>),
    /// The text is in many places: what the AI is told, to choose one.
    Repeated(Value),
}

pub fn highlight(
    reading: &Reading,
    current: &CurrentBook,
    window: &Window,
    book_id: &str,
    wanted: &Wanted,
) -> Answer<Value> {
    check_book(reading, book_id)?;
    let color = wanted.color.as_deref().map(parse_color).transpose()?;
    let color = color.unwrap_or(HighlightColor::Yellow);
    let note = wanted.note.as_deref();
    note.map(check_text).transpose()?;
    match locate(reading, current, window, wanted)? {
        Located::At(passage) => save(reading, &passage, color, note),
        Located::Repeated(places) => Ok(places),
    }
}

/// Finds the passage in the text and asks the window for its place on the page.
pub fn locate(
    reading: &Reading,
    current: &CurrentBook,
    window: &Window,
    wanted: &Wanted,
) -> Answer<Located> {
    let spans = find(reading, wanted)?;
    let span = match (spans.as_slice(), wanted.occurrence) {
        ([], _) => return Err(NOT_FOUND),
        (all, Some(number)) => *nth(all, number).ok_or(OCCURRENCE_NOT_FOUND)?,
        ([only], None) => *only,
        (all, None) => return repeated(reading, all).map(Located::Repeated),
    };
    let target = Target::new(reading, span)?;
    let passage = place(reading, window, &target)?;
    still_open(current, &reading.book.id)?;
    Ok(Located::At(Box::new(passage)))
}

fn nth(spans: &[TextSpan], number: u32) -> Option<&TextSpan> {
    spans.get(number.checked_sub(1)? as usize)
}

/// The user may have gone to another book while the window looked for the place.
fn still_open(current: &CurrentBook, book_id: &str) -> Answer<()> {
    let open = current.get().ok_or(NO_BOOK_OPEN)?;
    (open == book_id).then_some(()).ok_or(ANOTHER_BOOK_OPEN)
}

fn save(
    reading: &Reading,
    passage: &Passage,
    color: HighlightColor,
    note: Option<&str>,
) -> Answer<Value> {
    let library = &reading.store.library;
    let added = library.add_ai_highlight(&reading.book.id, passage, color, note);
    let (id, reason, color, note) = match added.map_err(|error| error.code())? {
        AiHighlight::Created(id) => (id, None, color, note.map(str::to_owned)),
        AiHighlight::Existing(there) => {
            let reason = Some("already_highlighted");
            (there.id, reason, there.color, there.note)
        }
    };
    let chapter = reading.chapter_view(&reading.chapters()?, passage.location.segment);
    let mut answer = json!({
        "bookId": reading.book.id,
        "id": id,
        "created": reason.is_none(),
        "reason": reason,
        "color": color.tag(),
        "bookContent": content(json!({
            "chapter": chapter, "quote": passage.quote, "note": note,
        })),
    });
    scanned::mark_quotes(reading, &mut answer, [passage])?;
    Ok(answer)
}

// --- In the text ---

fn find(reading: &Reading, wanted: &Wanted) -> Answer<Vec<TextSpan>> {
    let is_scoped = wanted.chapter.is_some() || wanted.page.is_some();
    let Some(text) = &wanted.text else {
        if wanted.until.is_some() || !is_scoped {
            return Err(DomainError::EmptyPassage.code());
        }
        return whole(reading, scope(reading, wanted)?);
    };
    let query = PassageQuery::parse(text, wanted.until.as_deref()).map_err(DomainError::code)?;
    let mut search = PassageSearch::new(query);
    scan(reading, scope(reading, wanted)?, |segment, text| {
        search.feed(segment, text);
    })?;
    Ok(search.finish())
}

/// The segments to look in.
fn scope(reading: &Reading, wanted: &Wanted) -> Answer<Range<u32>> {
    let mut scope = 0..u32::MAX;
    if let Some(number) = wanted.chapter {
        let chapters = reading.chapters()?;
        let index = number.checked_sub(1).ok_or(CHAPTER_NOT_FOUND)?;
        let chapter = chapters.get(index as usize).ok_or(CHAPTER_NOT_FOUND)?;
        scope = chapter.first..chapter.end;
    }
    if let Some(number) = wanted.page {
        let page = number.checked_sub(1).ok_or(PAGE_NOT_FOUND)?;
        if !reading.is_pdf() || page >= reading.segment_count() {
            return Err(PAGE_NOT_FOUND);
        }
        scope = scope.start.max(page)..scope.end.min(page + 1);
    }
    Ok(scope)
}

fn scan(reading: &Reading, scope: Range<u32>, mut visit: impl FnMut(u32, &str)) -> Answer<()> {
    let content = &reading.store.content;
    let scanned = content.scan(&reading.book.id, scope.start, |segment, text| {
        let inside = scope.contains(&segment);
        if inside {
            visit(segment, text);
        }
        inside
    });
    match scanned {
        // A book whose text could not be read has none.
        Err(StoreError::NotFound) => Err(NOT_FOUND),
        other => other.map_err(|error| error.code()),
    }
}

/// From the first letter to the last one; nothing if there is none.
fn whole(reading: &Reading, scope: Range<u32>) -> Answer<Vec<TextSpan>> {
    let mut span: Option<TextSpan> = None;
    scan(reading, scope, |segment, text| {
        let Some((start, end)) = trimmed(text) else {
            return;
        };
        let end = Location {
            segment,
            offset: end,
        };
        let start = Location {
            segment,
            offset: start,
        };
        span = Some(TextSpan {
            start: span.map_or(start, |span| span.start),
            end,
        });
    })?;
    Ok(span.into_iter().collect())
}

/// The UTF-16 units where the text without the spaces around it starts and ends.
fn trimmed(text: &str) -> Option<(u32, u32)> {
    let from_start = text.trim_start_matches(is_space);
    if from_start.is_empty() {
        return None;
    }
    let start = units(&text[..text.len() - from_start.len()]);
    Some((start, start + units(from_start.trim_end_matches(is_space))))
}

fn units(text: &str) -> u32 {
    text.encode_utf16().count() as u32
}

/// The places of a repeated text, for the AI to choose one by its `occurrence`.
fn repeated(reading: &Reading, spans: &[TextSpan]) -> Answer<Value> {
    let chapters = reading.chapters()?;
    let mut read = SegmentText::default();
    let mut places = Vec::new();
    for (number, span) in (1..).zip(spans.iter().take(MAX_LISTED)) {
        let (start, end) = (span.start, span.end);
        let quote = read.slice(
            reading,
            start.segment,
            start.offset,
            span.end_in(start.segment),
        )?;
        let before = read.slice(reading, start.segment, 0, start.offset)?;
        let after = read.slice(reading, end.segment, end.offset, u32::MAX)?;
        places.push(json!({
            "occurrence": number,
            "chapter": reading.chapter_view(&chapters, start.segment),
            "page": reading.is_pdf().then_some(start.segment + 1),
            "before": one_line(last_chars(&before, AROUND_CHARS)),
            "quote": one_line(first_chars(&quote, LISTED_CHARS)),
            "after": one_line(first_chars(&after, AROUND_CHARS)),
        }));
    }
    let mut answer = json!({
        "bookId": reading.book.id,
        "created": false,
        "reason": "repeated",
        "total": spans.len(),
        "bookContent": content(json!({ "places": places })),
    });
    let listed = &spans[..places.len()];
    scanned::mark(reading, &mut answer, |page| {
        let covers = |span: &TextSpan| (span.start.segment..=span.end.segment).contains(&page);
        listed.iter().any(covers)
    })?;
    Ok(answer)
}

fn first_chars(text: &str, count: usize) -> &str {
    let end = text.char_indices().nth(count).map_or(text.len(), |c| c.0);
    &text[..end]
}

fn last_chars(text: &str, count: usize) -> &str {
    let start = text.char_indices().rev().take(count).last();
    &text[start.map_or(text.len(), |c| c.0)..]
}

/// Every run of white space as one space.
fn one_line(text: &str) -> String {
    let mut line = String::with_capacity(text.len());
    for c in text.chars() {
        if !c.is_whitespace() {
            line.push(c);
        } else if !line.ends_with(' ') {
            line.push(' ');
        }
    }
    line
}

/// The last segment read: a TXT is a single one, and may be big.
#[derive(Default)]
struct SegmentText(Option<(u32, String)>);

impl SegmentText {
    fn slice(&mut self, reading: &Reading, segment: u32, from: u32, to: u32) -> Answer<String> {
        if self.0.as_ref().is_none_or(|(kept, _)| *kept != segment) {
            self.0 = Some((segment, reading.segment(segment)?));
        }
        let text = self.0.as_ref().map_or("", |(_, text)| text.as_str());
        Ok(slice_units(text, from as usize, to as usize).to_owned())
    }
}

// --- On the page ---

/// What one highlight will cover: a part for each page of a PDF, only one otherwise.
struct Target {
    start: Location,
    parts: Vec<Part>,
    prefix: String,
    suffix: String,
}

struct Part {
    segment: u32,
    start: u32,
    end: u32,
    text: String,
}

impl Target {
    fn new(reading: &Reading, span: TextSpan) -> Answer<Self> {
        let too_long = DomainError::PassageTooLong.code();
        let mut read = SegmentText::default();
        let around = MAX_CONTEXT_UNITS as u32;
        let mut parts: Vec<Part> = Vec::new();
        let mut size = 0;
        for segment in span.start.segment..=span.end.segment {
            let from = if segment == span.start.segment {
                span.start.offset
            } else {
                0
            };
            let text = read.slice(reading, segment, from, span.end_in(segment))?;
            // A page without text, such as a picture, is left out.
            let Some((skipped, length)) = trimmed(&text) else {
                continue;
            };
            // Nor can the window find a page of a PDF with only signs, such as "* * *".
            if reading.is_pdf() && !text.contains(char::is_alphanumeric) {
                continue;
            }
            size += length - skipped;
            parts.push(Part {
                segment,
                start: from + skipped,
                end: from + length,
                text: text.trim_matches(is_space).to_owned(),
            });
            if size as usize > MAX_QUOTE_UNITS || parts.len() > MAX_HIGHLIGHT_PAGES {
                return Err(too_long);
            }
        }
        if !reading.is_pdf() && parts.len() > 1 {
            return Err(CROSSES_PARTS);
        }
        let (Some(first), Some(last)) = (parts.first(), parts.last()) else {
            return Err(NOT_FOUND);
        };
        let start = Location {
            segment: first.segment,
            offset: first.start,
        };
        let before = first.start.saturating_sub(around);
        let after = last.end.saturating_add(around);
        Ok(Self {
            start,
            prefix: read.slice(reading, first.segment, before, first.start)?,
            suffix: read.slice(reading, last.segment, last.end, after)?,
            parts,
        })
    }

    fn request(&self, id: &str, book_id: &str, left: Duration) -> Value {
        let parts: Vec<Value> = self
            .parts
            .iter()
            .map(|part| {
                json!({ "segment": part.segment, "start": part.start, "end": part.end,
                    "text": part.text })
            })
            .collect();
        json!({
            "requestId": id,
            "bookId": book_id,
            "waitMs": left.as_millis() as u64,
            "parts": parts,
            "prefix": self.prefix,
            "suffix": self.suffix,
        })
    }

    /// The place has the text asked for and is where the app found it. In a PDF the
    /// window reads the page with another library: only the letters and the page tell.
    fn is(&self, passage: &Passage, format: BookFormat) -> bool {
        let texts: Vec<&str> = self.parts.iter().map(|part| part.text.as_str()).collect();
        let text = texts.join(" ");
        match format {
            BookFormat::Pdf => {
                passage.location.segment == self.start.segment
                    && same_letters(&text, &passage.quote)
            }
            _ => passage.location == self.start && same_text(&text, &passage.quote),
        }
    }
}

/// Asks the window for the place and checks what it says.
fn place(reading: &Reading, window: &Window, target: &Target) -> Answer<Passage> {
    let left = window.deadline.saturating_duration_since(Instant::now());
    if left.is_zero() {
        return Err(NOT_RESPONDING);
    }
    let (id, receiver) = window.requests.open()?;
    (window.ask)(target.request(&id, &reading.book.id, left));
    let place = window.requests.wait(&id, &receiver, left)?;
    if place.as_ref().is_some_and(|place| place == FIXED_LAYOUT) {
        return Err(NOT_HIGHLIGHTABLE);
    }
    let place = place.and_then(|place| serde_json::from_value::<HighlightPlace>(place).ok());
    let passage = annotations::passage(place.ok_or(NOT_PLACED)?, &reading.book);
    let passage = passage.map_err(|_| NOT_PLACED)?;
    let is_it = target.is(&passage, reading.format());
    is_it.then_some(passage).ok_or(NOT_PLACED)
}
