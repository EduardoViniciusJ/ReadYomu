//! The highlights and notes of the books, as the interface sends and shows them.

use readyomu_domain::{HighlightAnchor, NoteAnchor};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::store::Store;

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// Where a highlight is. The numbers are signed, and the anchor is raw, so that a
/// bad value gets a stable code too.
#[derive(Debug, Deserialize)]
pub struct HighlightPlace {
    segment: i64,
    offset: i64,
    anchor: Value,
    quote: String,
    prefix: String,
    suffix: String,
}

#[derive(Debug, Deserialize)]
pub struct NotePlace {
    segment: i64,
    offset: i64,
    anchor: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HighlightView {
    id: String,
    segment: u32,
    offset: u32,
    anchor: HighlightAnchor,
    quote: String,
    prefix: String,
    suffix: String,
    color: &'static str,
    note: Option<String>,
    /// The text was not found in the book.
    orphan: bool,
    created_at: i64,
    updated_at: i64,
}

/// `segment`, `offset` and `anchor` are `None` in a note of the whole book.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteView {
    id: String,
    segment: Option<u32>,
    offset: Option<u32>,
    anchor: Option<NoteAnchor>,
    body: String,
    source: &'static str,
    created_at: i64,
    updated_at: i64,
}

// The code comes in the next commit; the tests describe it.
const TODO: &str = "not_implemented";

pub fn highlights(_: &Store, _: &str) -> Result<Vec<HighlightView>> {
    Err(TODO)
}

pub fn add_highlight(
    _: &Store,
    _: &str,
    _: HighlightPlace,
    _: &str,
    _: Option<&str>,
) -> Result<HighlightView> {
    Err(TODO)
}

pub fn set_color(_: &Store, _: &str, _: &str) -> Result<()> {
    Err(TODO)
}

pub fn set_note(_: &Store, _: &str, _: Option<&str>) -> Result<()> {
    Err(TODO)
}

pub fn move_highlight(_: &Store, _: &str, _: HighlightPlace) -> Result<HighlightView> {
    Err(TODO)
}

pub fn mark_orphan(_: &Store, _: &str) -> Result<()> {
    Err(TODO)
}

pub fn delete_highlight(_: &Store, _: &str) -> Result<()> {
    Err(TODO)
}

pub fn notes(_: &Store, _: &str) -> Result<Vec<NoteView>> {
    Err(TODO)
}

pub fn add_note(_: &Store, _: &str, _: Option<NotePlace>, _: &str) -> Result<NoteView> {
    Err(TODO)
}

pub fn edit_note(_: &Store, _: &str, _: &str) -> Result<()> {
    Err(TODO)
}

pub fn delete_note(_: &Store, _: &str) -> Result<()> {
    Err(TODO)
}
