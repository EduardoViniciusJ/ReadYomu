//! A link of an exported note: the last one that arrived waits here until the window
//! asks, and is only answered after the database agrees with it.

use std::fs;
use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};

use readyomu_domain::{BOOK_LINK_SCHEME, BookLink, LinkTarget};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::library::find;
use crate::store::{Store, StoreError};

const INVALID: &str = "book_link_invalid";
const BOOK_MISSING: &str = "book_link_book_missing";
const ITEM_MISSING: &str = "book_link_item_missing";

/// Where the window goes: a book and one of its highlights or notes.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkedPlace {
    pub book_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub highlight: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// The link not yet taken by the window. A newer one replaces it.
#[derive(Default)]
pub struct PendingLink(Mutex<Option<String>>);

impl PendingLink {
    pub fn keep(&self, link: String) {
        *self.slot() = Some(link);
    }

    pub fn take(&self) -> Option<String> {
        self.slot().take()
    }

    /// A panic elsewhere leaves a whole value: the slot is still good.
    fn slot(&self) -> MutexGuard<'_, Option<String>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The window is told that a link waits. The event carries nothing.
pub const EVENT: &str = "book-link";

/// The link among the arguments of the program: only the program and one link.
pub fn from_args(args: &[String]) -> Option<String> {
    let [_, link] = args else { return None };
    let rest = link.strip_prefix(BOOK_LINK_SCHEME)?;
    rest.starts_with(':').then(|| link.clone())
}

/// Keeps the link of these arguments, if any, and tells the window.
pub fn receive<R: Runtime>(app: &AppHandle<R>, args: &[String]) {
    let Some(link) = from_args(args) else { return };
    app.state::<PendingLink>().keep(link);
    // Without a window yet, the link waits until it asks.
    let _ = app.emit_to("main", EVENT, ());
}

/// Holds the version and the link of the app that started an update.
const UPDATE_MARK: &str = "link-before-update";

/// Installing an update reopens the app with the arguments it has now, so their link,
/// already followed, is remembered; an installation that fails leaves no mark.
pub fn mark_during_update<E>(
    data_dir: &Path,
    args: &[String],
    version: &str,
    install: impl FnOnce() -> Result<(), E>,
) -> Result<(), E> {
    let mark = data_dir.join(UPDATE_MARK);
    if let Some(link) = from_args(args) {
        // Best effort: without the mark, the link is only followed once more.
        let _ = fs::write(&mark, format!("{version}\n{link}"));
    }
    let installed = install();
    if installed.is_err() {
        let _ = fs::remove_file(&mark);
    }
    installed
}

/// The link the app started with, unless it is the one an update brought back. With the
/// same version nothing was installed (the user gave up), so the link is a new click.
pub fn receive_at_start<R: Runtime>(app: &AppHandle<R>, data_dir: &Path, args: &[String]) {
    let mark = data_dir.join(UPDATE_MARK);
    let marked = fs::read_to_string(&mark).ok();
    // Good for one start only.
    let _ = fs::remove_file(&mark);
    let version = app.package_info().version.to_string();
    let followed = marked
        .as_deref()
        .and_then(|text| text.split_once('\n'))
        .filter(|(before, _)| *before != version)
        .map(|(_, link)| link);
    if followed.is_none() || from_args(args).as_deref() != followed {
        receive(app, args);
    }
}

/// The text of the link is not trusted: this only reads.
pub fn resolve(store: &Store, link: &str) -> Result<LinkedPlace, &'static str> {
    let BookLink { book, target } = BookLink::parse(link).ok_or(INVALID)?;
    find(store, &book).map_err(|code| match code {
        "not_found" => BOOK_MISSING,
        other => other,
    })?;
    check_owner(store, &book, &target)?;
    let (highlight, note) = match target {
        LinkTarget::Highlight(id) => (Some(id), None),
        LinkTarget::Note(id) => (None, Some(id)),
    };
    Ok(LinkedPlace {
        book_id: book,
        highlight,
        note,
    })
}

/// The highlight or the note exists and is of this book.
fn check_owner(store: &Store, book: &str, target: &LinkTarget) -> Result<(), &'static str> {
    let owner = match target {
        LinkTarget::Highlight(id) => store.library.highlight(id).map(|item| item.book_id),
        LinkTarget::Note(id) => store.library.note(id).map(|item| item.book_id),
    };
    match owner {
        Ok(owner) if owner == book => Ok(()),
        Ok(_) | Err(StoreError::NotFound) => Err(ITEM_MISSING),
        Err(error) => Err(error.code()),
    }
}
