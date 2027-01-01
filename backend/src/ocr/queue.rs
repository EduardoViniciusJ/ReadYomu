//! Which books wait to be read, which one is being read and what went wrong.

use std::{
    collections::{HashMap, VecDeque},
    sync::{
        Arc, Condvar, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
};

use super::OcrState;

/// Why a book was not read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Problem {
    /// The engine does not have the one of the book, if anybody knows which it is.
    Language(Option<String>),
    Failed(&'static str),
}

impl From<&'static str> for Problem {
    fn from(code: &'static str) -> Self {
        Self::Failed(code)
    }
}

/// The book being read.
#[derive(Debug, Clone)]
pub struct Current {
    pub book_id: String,
    pub stop: Arc<AtomicBool>,
}

#[derive(Default)]
struct Books {
    /// The ones left by the last run are in `waiting`.
    loaded: bool,
    waiting: VecDeque<String>,
    current: Option<Current>,
    problems: HashMap<String, Problem>,
}

/// The wishes saved in the database change together with the queue, under its lock.
#[derive(Default)]
pub struct Queue {
    books: Mutex<Books>,
    changed: Condvar,
}

impl Queue {
    /// The books left by the last run, before the ones asked for since the app opened.
    pub fn load(&self, left: Vec<String>) {
        let mut books = self.lock();
        let asked = std::mem::take(&mut books.waiting);
        books.waiting = left.into();
        for book_id in asked {
            if !books.waiting.contains(&book_id) {
                books.waiting.push_back(book_id);
            }
        }
        books.loaded = true;
        self.changed.notify_all();
    }

    /// Waits for the next book.
    pub fn next(&self) -> Current {
        let mut books = self.lock();
        loop {
            if let Some(book_id) = books.waiting.pop_front() {
                let stop = Arc::default();
                let current = Current { book_id, stop };
                books.current = Some(current.clone());
                return current;
            }
            books = self.wait(books);
        }
    }

    pub fn end(&self, current: &Current, problem: Option<Problem>) {
        let mut books = self.lock();
        books.current = None;
        if let Some(problem) = problem {
            books.problems.insert(current.book_id.clone(), problem);
        }
        self.changed.notify_all();
    }

    /// Puts a book in the queue. If it is being read, it starts again after `save`: it may
    /// be in another language now.
    pub fn push<E>(&self, book_id: &str, save: impl FnOnce() -> Result<(), E>) -> Result<(), E> {
        let mut books = self.lock();
        save()?;
        books.problems.remove(book_id);
        if let Some(current) = books.reading(book_id) {
            current.stop.store(true, Ordering::SeqCst);
        }
        if !books.waiting.iter().any(|waiting| waiting == book_id) {
            books.waiting.push_back(book_id.to_owned());
        }
        self.changed.notify_all();
        Ok(())
    }

    pub fn cancel<E>(&self, book_id: &str, save: impl FnOnce() -> Result<(), E>) -> Result<(), E> {
        let mut books = self.lock();
        save()?;
        books.forget(book_id);
        Ok(())
    }

    /// Takes a book out and waits until nobody reads it. Whether it was here, also as one
    /// that could not be read.
    pub fn let_go(&self, book_id: &str) -> bool {
        let mut books = self.lock();
        let was_here = books.ids().any(|id| id == book_id);
        books.forget(book_id);
        while books.reading(book_id).is_some() {
            books = self.wait(books);
        }
        was_here
    }

    /// The book being read, the ones that wait and the ones that could not be read.
    pub fn ids(&self) -> Vec<String> {
        let books = self.lock();
        let mut ids: Vec<String> = Vec::new();
        for id in books.ids() {
            if !ids.contains(id) {
                ids.push(id.clone());
            }
        }
        ids
    }

    /// `None`, without saving, if the reading was told to stop.
    pub fn unless_stopped<E>(
        &self,
        current: &Current,
        save: impl FnOnce() -> Result<(), E>,
    ) -> Result<Option<()>, E> {
        let _books = self.lock();
        if current.stop.load(Ordering::SeqCst) {
            return Ok(None);
        }
        save().map(Some)
    }

    /// `None` when nobody is reading it nor will.
    pub fn doing(&self, book_id: &str) -> Option<OcrState> {
        let books = self.lock();
        if books.waiting.iter().any(|waiting| waiting == book_id) {
            return Some(OcrState::Queued);
        }
        let current = books.reading(book_id);
        current.map(|_| OcrState::Reading)
    }

    pub fn problem(&self, book_id: &str) -> Option<Problem> {
        self.lock().problems.get(book_id).cloned()
    }

    /// Before that, a book left in the middle is not here yet.
    pub fn is_loaded(&self) -> bool {
        self.lock().loaded
    }

    /// What is inside stays valid even if a thread panicked while holding it.
    fn lock(&self) -> MutexGuard<'_, Books> {
        self.books.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn wait<'a>(&self, books: MutexGuard<'a, Books>) -> MutexGuard<'a, Books> {
        let woken = self.changed.wait(books);
        woken.unwrap_or_else(PoisonError::into_inner)
    }
}

impl Books {
    /// A book told to start again is here twice.
    fn ids(&self) -> impl Iterator<Item = &String> {
        let current = self.current.iter().map(|current| &current.book_id);
        current.chain(&self.waiting).chain(self.problems.keys())
    }

    fn reading(&self, book_id: &str) -> Option<&Current> {
        let current = self.current.as_ref();
        current.filter(|current| current.book_id == book_id)
    }

    fn forget(&mut self, book_id: &str) {
        self.waiting.retain(|waiting| waiting != book_id);
        self.problems.remove(book_id);
        if let Some(current) = self.reading(book_id) {
            current.stop.store(true, Ordering::SeqCst);
        }
    }
}
