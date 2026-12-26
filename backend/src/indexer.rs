//! Keeps the search index equal to the library, in the background.

use std::{
    collections::HashMap,
    sync::{
        Mutex, PoisonError,
        mpsc::{self, Sender},
    },
    thread,
};

use tauri::{AppHandle, Manager, Runtime};

use crate::store::{Database, Store, StoreError};

/// The thread that indexes. It works when the app opens and each time it is woken.
pub struct Indexer(Mutex<Sender<()>>);

impl Indexer {
    pub fn start<R: Runtime>(app: &AppHandle<R>) -> Self {
        let (wake, woken) = mpsc::channel();
        let app = app.clone();
        thread::spawn(move || {
            for () in &woken {
                // One pass answers every call made until now.
                while woken.try_recv().is_ok() {}
                if let Ok(store) = app.state::<Database>().store() {
                    // What failed is tried again next time; the search works without it.
                    let _ = sync(store);
                }
            }
        });
        let indexer = Self(Mutex::new(wake));
        indexer.wake();
        indexer
    }

    /// The library changed.
    pub fn wake(&self) {
        // The thread lives as long as the app, so the send cannot fail.
        let _ = self
            .0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .send(());
    }
}

/// Indexes the books that are missing and takes out the ones that left the library.
/// Returns how many it indexed.
pub fn sync(store: &Store) -> Result<usize, StoreError> {
    if !store.search.is_open() {
        return Ok(0);
    }
    // Its own connection: indexing a book must not hold the one of the search.
    let texts = store.texts.another()?;
    let mut wanted = HashMap::new();
    for book in store.library.books()? {
        if let Some(version) = texts.version(&book.id)? {
            wanted.insert(book.id, version);
        }
    }
    let indexed = store.search.versions();
    for id in indexed.keys().filter(|id| !wanted.contains_key(*id)) {
        store.search.remove(id)?;
    }
    wanted.retain(|id, version| indexed.get(id) != Some(version));
    for (id, version) in &wanted {
        store.search.add(&texts, id, *version)?;
        // Removed meanwhile: the one who removed it woke the indexer too early.
        if texts.version(id)? != Some(*version) {
            store.search.remove(id)?;
        }
    }
    Ok(wanted.len())
}
