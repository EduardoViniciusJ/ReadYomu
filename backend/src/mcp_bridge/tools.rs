//! What each tool answers. Only ReadYomu data of the open book, through the same
//! rules as the window.

use readyomu_protocol::Tool;
use serde_json::{Value, json};

use super::context::{NO_BOOK_OPEN, Reading, content, short};
use super::passage::{self, Wanted, Window};
use super::{canvas, last_session, lists, memory, reading, writing};
use crate::current_book::CurrentBook;
use crate::library;
use crate::store::Store;

pub fn answer(
    store: &Store,
    current: &CurrentBook,
    window: &Window,
    tool: Tool,
) -> Result<Value, &'static str> {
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
        Tool::ReadLastSession { cursor } => last_session::read(&reading, cursor.as_deref()),
        Tool::CreateNote { book_id, body } => writing::create_note(&reading, &book_id, &body),
        Tool::EditNote { book_id, id, body } => writing::edit_note(&reading, &book_id, &id, &body),
        Tool::CreateHighlight {
            book_id,
            color,
            note,
        } => writing::create_highlight(&reading, &book_id, &color, note.as_deref()),
        Tool::HighlightPassage {
            book_id,
            text,
            until,
            chapter,
            page,
            occurrence,
            color,
            note,
        } => {
            let wanted = Wanted {
                text,
                until,
                chapter,
                page,
                occurrence,
                color,
                note,
            };
            passage::highlight(&reading, current, window, &book_id, &wanted)
        }
        Tool::EditHighlight {
            book_id,
            id,
            color,
            note,
        } => writing::edit_highlight(&reading, &book_id, &id, color.as_deref(), note.as_deref()),
        Tool::ReadCanvas { cursor } => canvas::read(&reading, cursor),
        Tool::CreateCanvasCard {
            book_id,
            text,
            quote,
            chapter,
            page,
            occurrence,
            from,
            label,
        } => {
            let passage = Wanted {
                text: quote,
                chapter,
                page,
                occurrence,
                ..Wanted::default()
            };
            let card = canvas::NewCard {
                text,
                passage,
                from,
                label,
            };
            canvas::create_card(&reading, current, window, &book_id, &card)
        }
        Tool::LinkCanvasCards {
            book_id,
            from,
            to,
            label,
        } => canvas::link_cards(&reading, &book_id, &from, &to, label.as_deref()),
        Tool::ArrangeCanvas { book_id } => canvas::arrange(&reading, &book_id),
        Tool::ReadMemory { book_id } => memory::read(&reading, &book_id),
        Tool::SaveBookMemory {
            book_id,
            text,
            replaces,
        } => memory::save_of_book(&reading, &book_id, &text, replaces.as_deref()),
        Tool::SaveUserMemory { book_id, text } => memory::save_of_user(&reading, &book_id, &text),
    }
}

/// What the AI learns about the open book. No file path, no hash. Title, author
/// and language come from the book file, so they travel marked as content, cut short.
/// `colorNames` is there only when the user named a color.
fn current_book(store: &Store, current: &CurrentBook) -> Result<Value, &'static str> {
    let id = current.get().ok_or(NO_BOOK_OPEN)?;
    let book = library::find(store, &id)?;
    let from_file = json!({
        "title": short(&book.title),
        "author": book.author.as_deref().map(short),
        "language": book.language.as_deref().map(short),
    });
    let mut answer = json!({
        "id": book.id,
        "format": book.format.tag(),
        "pageCount": book.page_count,
        "progress": book.progress,
        "memory": memory::count(store, &book.id)?,
        "bookContent": content(from_file),
    });
    let names = store.library.color_names().map_err(|error| error.code())?;
    if !names.is_empty() {
        answer["colorNames"] = json!(names);
    }
    Ok(answer)
}
