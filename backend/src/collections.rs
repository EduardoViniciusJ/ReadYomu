//! The collections of the user, as the interface sends and shows them.

use serde::Serialize;

use crate::library::find;
use crate::store::{Collection, Store, StoreError};

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

const COLLECTION_NOT_FOUND: &str = "collection_not_found";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionView {
    id: String,
    name: String,
    book_ids: Vec<String>,
}

impl From<Collection> for CollectionView {
    fn from(collection: Collection) -> Self {
        Self {
            id: collection.id,
            name: collection.name,
            book_ids: collection.book_ids,
        }
    }
}

pub fn list(store: &Store) -> Result<Vec<CollectionView>> {
    let collections = store.library.collections().map_err(code)?;
    Ok(collections.into_iter().map(CollectionView::from).collect())
}

pub fn create(store: &Store, name: &str) -> Result<CollectionView> {
    let name = name.trim();
    let id = store.library.create_collection(name).map_err(code)?;
    Ok(CollectionView {
        id,
        name: name.into(),
        book_ids: Vec::new(),
    })
}

pub fn rename(store: &Store, id: &str, name: &str) -> Result<()> {
    let renamed = store.library.rename_collection(id, name);
    renamed.map_err(collection_code)
}

pub fn delete(store: &Store, id: &str) -> Result<()> {
    store.library.delete_collection(id).map_err(collection_code)
}

/// Puts the book in the collection or takes it out. Nothing changes if it is
/// already so.
pub fn set_book(store: &Store, id: &str, book_id: &str, included: bool) -> Result<()> {
    let book = find(store, book_id)?;
    let library = &store.library;
    if !library.has_collection(id).map_err(code)? {
        return Err(COLLECTION_NOT_FOUND);
    }
    let changed = if included {
        library.add_to_collection(id, &book.id)
    } else {
        library.remove_from_collection(id, &book.id)
    };
    changed.map_err(code)
}

fn code(error: StoreError) -> &'static str {
    error.code()
}

/// `not_found` is about a book for the interface.
fn collection_code(error: StoreError) -> &'static str {
    match error {
        StoreError::NotFound => COLLECTION_NOT_FOUND,
        error => error.code(),
    }
}
