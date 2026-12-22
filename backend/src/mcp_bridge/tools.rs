//! What each tool reads. Only ReadYomu data of the open book, through the same
//! rules as the window, and with the no-spoiler mode applied here.

use readyomu_protocol::Tool;
use serde::Serialize;
use serde_json::Value;

use super::context::{NO_BOOK_OPEN, Reading};
use super::{lists, reading};
use crate::current_book::CurrentBook;
use crate::library;
use crate::store::{Book, Store};

pub fn answer(store: &Store, current: &CurrentBook, tool: Tool) -> Result<Value, &'static str> {
    if tool == Tool::GetCurrentBook {
        return to_value(&current_book(store, current)?);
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

/// What the AI learns about the open book. No file path, no hash.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenBook {
    id: String,
    title: String,
    author: Option<String>,
    language: Option<String>,
    format: &'static str,
    /// PDF only.
    page_count: Option<u32>,
    /// From 0 to 1.
    progress: f64,
}

impl From<Book> for OpenBook {
    fn from(book: Book) -> Self {
        Self {
            id: book.id,
            title: book.title,
            author: book.author,
            language: book.language,
            format: book.format.tag(),
            page_count: book.page_count,
            progress: book.progress,
        }
    }
}

fn current_book(store: &Store, current: &CurrentBook) -> Result<OpenBook, &'static str> {
    let id = current.get().ok_or(NO_BOOK_OPEN)?;
    Ok(library::find(store, &id)?.into())
}

fn to_value<T: Serialize>(value: &T) -> Result<Value, &'static str> {
    serde_json::to_value(value).map_err(|_| "invalid_value")
}
