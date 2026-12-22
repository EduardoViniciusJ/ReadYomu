//! What each tool reads. Only ReadYomu data, through the same rules as the window.

use readyomu_protocol::Tool;
use serde::Serialize;
use serde_json::Value;

use crate::current_book::CurrentBook;
use crate::library;
use crate::store::{Book, Store};

/// No book is open in the reader.
const NO_BOOK_OPEN: &str = "no_book_open";

pub fn answer(store: &Store, current: &CurrentBook, tool: Tool) -> Result<Value, &'static str> {
    match tool {
        Tool::GetCurrentBook => to_value(&current_book(store, current)?),
        _ => Err("not_implemented"),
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
