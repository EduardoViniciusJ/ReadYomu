//! The canvas of each book. These commands use the disk, so they run off the main thread.

use std::borrow::Cow;

use readyomu_domain::{DomainError, MAX_CANVAS_IMAGE_BYTES};
use tauri::{
    Runtime, State, WebviewWindow,
    ipc::{InvokeBody, Request, Response},
};
use tauri_plugin_dialog::DialogExt;

use super::{CommandError, authorize, store};
use crate::base64;
use crate::canvas::{self, CanvasChangesInput, CanvasSummary, CanvasView};
use crate::canvas_export::{self, BoardFile, MAX_EXPORT_BYTES, TOO_LARGE};
use crate::canvas_images::{self, AddedImage};
use crate::library::find;
use crate::store::Database;

/// The books that have something on their canvas.
#[tauri::command(async)]
pub fn list_canvases<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
) -> Result<Vec<CanvasSummary>, CommandError> {
    authorize(window.label())?;
    Ok(canvas::list(store(&database)?)?)
}

#[tauri::command(async)]
pub fn get_canvas<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<CanvasView, CommandError> {
    authorize(window.label())?;
    Ok(canvas::get(store(&database)?, &book_id)?)
}

/// Saves what changed since the last time: all of it, or nothing.
#[tauri::command(async)]
pub fn save_canvas<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    changes: CanvasChangesInput,
) -> Result<(), CommandError> {
    authorize(window.label())?;
    Ok(canvas::save(store(&database)?, &book_id, changes)?)
}

/// The file was not written: the folder is read-only, the disk is full, and so on.
const NOT_EXPORTED: &str = "canvas_not_exported";

/// What a call may bring, and the code when it is something else.
struct Limits {
    bytes: usize,
    too_large: &'static str,
    not_bytes: &'static str,
}

/// The bytes of a call, and its book, which comes in a header. An unreadable header is
/// no book. The bytes come as base64 when the window could not send them raw.
fn raw<'a>(
    request: &'a Request<'_>,
    limits: &Limits,
) -> Result<(&'a str, Cow<'a, [u8]>), CommandError> {
    let book = request.headers().get("book-id");
    let book = book.and_then(|id| id.to_str().ok()).unwrap_or_default();
    match request.body() {
        InvokeBody::Raw(bytes) => Ok((book, bytes.into())),
        InvokeBody::Json(serde_json::Value::String(text)) => {
            if base64::decoded_len(text) > limits.bytes {
                return Err(limits.too_large.into());
            }
            let bytes = base64::decode(text).ok_or(limits.not_bytes)?;
            Ok((book, bytes.into()))
        }
        InvokeBody::Json(_) => Err(limits.not_bytes.into()),
    }
}

/// Asks the user for a picture and keeps a copy of it. `None` when the user gave up.
/// The window never chooses a path.
#[tauri::command(async)]
pub fn choose_canvas_image<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
) -> Result<Option<AddedImage>, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    find(store, &book_id)?;
    let dialog = window.dialog().file().set_parent(&window);
    let dialog = dialog.add_filter("PNG, JPEG, WebP", &["png", "jpg", "jpeg", "webp"]);
    let Some(chosen) = dialog.blocking_pick_file() else {
        return Ok(None);
    };
    let path = chosen.into_path().map_err(|_| "file_unreadable")?;
    let added = canvas_images::add_file(store, database.dir(), &book_id, &path)?;
    Ok(Some(added))
}

/// The body is the picture; the book comes in the `book-id` header.
#[tauri::command(async)]
pub fn add_canvas_image<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    request: Request<'_>,
) -> Result<AddedImage, CommandError> {
    authorize(window.label())?;
    let limits = Limits {
        bytes: MAX_CANVAS_IMAGE_BYTES,
        too_large: DomainError::ImageTooLarge.code(),
        not_bytes: DomainError::InvalidImage.code(),
    };
    let (book_id, bytes) = raw(&request, &limits)?;
    let added = canvas_images::add(store(&database)?, database.dir(), book_id, &bytes)?;
    Ok(added)
}

/// The bytes of a picture of the book.
#[tauri::command(async)]
pub fn read_canvas_image<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    book_id: String,
    image_id: String,
) -> Result<Response, CommandError> {
    authorize(window.label())?;
    let store = store(&database)?;
    let bytes = canvas_images::read(store, database.dir(), &book_id, &image_id)?;
    Ok(Response::new(bytes))
}

/// The body is the board, as a PNG or an SVG; the book comes in the `book-id` header.
/// Asks where to save it. False when the user gave up.
#[tauri::command(async)]
pub fn export_canvas<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    request: Request<'_>,
) -> Result<bool, CommandError> {
    authorize(window.label())?;
    let limits = Limits {
        bytes: MAX_EXPORT_BYTES,
        too_large: TOO_LARGE,
        not_bytes: NOT_EXPORTED,
    };
    let (book_id, bytes) = raw(&request, &limits)?;
    let book = find(store(&database)?, book_id)?;
    let file = BoardFile::read(&bytes)?;
    let extension = file.extension();
    let dialog = window.dialog().file().set_parent(&window);
    let dialog = dialog.set_file_name(canvas_export::file_name(&book.title, file));
    let dialog = dialog.add_filter(extension.to_uppercase(), &[extension]);
    let Some(chosen) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let path = chosen.into_path().map_err(|_| NOT_EXPORTED)?;
    canvas_export::write(&path, &bytes)?;
    Ok(true)
}
