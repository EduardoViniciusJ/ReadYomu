//! What each tool reads. Only ReadYomu data of the open book, through the same
//! rules as the window, and with the no-spoiler mode applied here.

use readyomu_protocol::Tool;
use serde_json::{Value, json};

use super::context::{NO_BOOK_OPEN, Reading, content, short};
use super::{lists, reading};
use crate::current_book::CurrentBook;
use crate::library;
use crate::store::Store;

pub fn answer(store: &Store, current: &CurrentBook, tool: Tool) -> Result<Value, &'static str> {
    if tool == Tool::GetCurrentBook {
        return current_book(store, current);
    }
    let reading = Reading::new(store, current)?;
    match tool {
        Tool::GetCurrentBook | Tool::GetCurrentPosition => reading::position(&reading),
        Tool::ReadCurrentPage { cursor } => reading::page(&reading, cursor),
        Tool::GetSelection => reading::selection(&reading),
        Tool::SearchBook { query, cursor } => lists::search(&reading, &query, cursor.as_deref()),
        Tool::ReadChapter { chapter, cursor } => reading::chapter(&reading, chapter, cursor),
        Tool::ListHighlights { cursor } => lists::highlights(&reading, cursor),
        Tool::ListNotes { cursor } => lists::notes(&reading, cursor),
    }
}

/// What the AI learns about the open book. No file path, no hash. Title, author
/// and language come from the book file, so they travel marked as content, cut short.
fn current_book(store: &Store, current: &CurrentBook) -> Result<Value, &'static str> {
    let id = current.get().ok_or(NO_BOOK_OPEN)?;
    let book = library::find(store, &id)?;
    let from_file = json!({
        "title": short(&book.title),
        "author": book.author.as_deref().map(short),
        "language": book.language.as_deref().map(short),
    });
    Ok(json!({
        "id": book.id,
        "format": book.format.tag(),
        "pageCount": book.page_count,
        "progress": book.progress,
        "bookContent": content(from_file),
    }))
}
