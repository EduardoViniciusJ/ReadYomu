//! What the AI remembers, as the interface shows it.

use serde::Serialize;

use crate::library::find;
use crate::store::{Memory, Store, StoreError};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryView {
    /// Of the book asked for; empty without one.
    pub book: Vec<BookFact>,
    /// About the user, accepted.
    pub user: Vec<UserFact>,
    /// About the user, not given to the AI until they accept it.
    pub pending: Vec<UserFact>,
    /// The memory about the user is on.
    pub user_on: bool,
    /// The AI saved something for the first time and the user has not been told.
    pub notice_due: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BookFact {
    pub id: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct UserFact {
    pub id: String,
    pub text: String,
    /// Title of the book it came from, while it exists.
    pub from: Option<String>,
}

impl From<Memory> for BookFact {
    fn from(memory: Memory) -> Self {
        Self {
            id: memory.id,
            text: memory.text,
        }
    }
}

impl From<Memory> for UserFact {
    fn from(memory: Memory) -> Self {
        Self {
            id: memory.id,
            text: memory.text,
            from: memory.from,
        }
    }
}

/// Every failure is the stable code the interface translates.
pub fn view(store: &Store, book_id: Option<&str>) -> Result<MemoryView, &'static str> {
    let book = book_id.map(|id| find(store, id)).transpose()?;
    read(store, book.as_ref().map(|book| book.id.as_str())).map_err(|error| error.code())
}

fn read(store: &Store, book_id: Option<&str>) -> Result<MemoryView, StoreError> {
    let library = &store.library;
    let of_book = book_id.map(|id| library.book_memories(id)).transpose()?;
    let facts = |all: Vec<Memory>| all.into_iter().map(UserFact::from).collect();
    Ok(MemoryView {
        book: of_book.into_iter().flatten().map(BookFact::from).collect(),
        user: facts(library.user_memories(true)?),
        pending: facts(library.user_memories(false)?),
        user_on: library.is_user_memory_on()?,
        notice_due: library.is_memory_notice_due()?,
    })
}
