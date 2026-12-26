//! Which book the reader has open now, what it shows and what the user selected,
//! for the AI tools. Only in memory: when the app starts, no book is open.

use std::sync::{Mutex, MutexGuard, PoisonError};

use readyomu_domain::Location;

use crate::store::Passage;

/// A place in the book, from `start` to `end`, already checked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    pub start: Location,
    pub end: Location,
}

/// What the user selected. `text` is what the window saw: only a PDF uses it.
#[derive(Debug, Clone, PartialEq)]
pub struct Selection {
    pub span: Span,
    pub text: String,
    /// The window left out the end of a long text.
    pub truncated: bool,
    /// What a highlight of it would be, already checked; `None` if it cannot be one.
    pub passage: Option<Passage>,
}

/// The open book as the AI tools see it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct OpenBook {
    pub id: String,
    /// What the reader shows; `None` until it tells.
    pub view: Option<Span>,
    pub selection: Option<Selection>,
}

#[derive(Debug, Default)]
pub struct CurrentBook(Mutex<Option<OpenBook>>);

impl CurrentBook {
    /// Nothing on screen or selected yet.
    pub fn open(&self, id: &str) {
        *self.lock() = Some(OpenBook {
            id: id.to_owned(),
            ..OpenBook::default()
        });
    }

    /// Only if `id` is the open one: another book may have been opened since.
    pub fn close(&self, id: &str) {
        let mut current = self.lock();
        if current.as_ref().is_some_and(|book| book.id == id) {
            *current = None;
        }
    }

    pub fn get(&self) -> Option<String> {
        self.lock().as_ref().map(|book| book.id.clone())
    }

    pub fn snapshot(&self) -> Option<OpenBook> {
        self.lock().clone()
    }

    /// Ignored for a book that is not the open one.
    pub fn show(&self, id: &str, view: Span) {
        self.change(id, |book| book.view = Some(view));
    }

    /// Ignored for a book that is not the open one.
    pub fn select(&self, id: &str, selection: Option<Selection>) {
        self.change(id, |book| book.selection = selection);
    }

    fn change(&self, id: &str, change: impl FnOnce(&mut OpenBook)) {
        if let Some(book) = self.lock().as_mut().filter(|book| book.id == id) {
            change(book);
        }
    }

    /// A plain value: a panic while holding it leaves nothing half done.
    fn lock(&self) -> MutexGuard<'_, Option<OpenBook>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
