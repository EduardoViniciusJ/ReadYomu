//! The names of the highlight colors. These commands use the disk, so they run off the
//! main thread.

use readyomu_domain::check_color_name;
use tauri::{Runtime, State, WebviewWindow};

use super::{CommandError, authorize, store};
use crate::annotations::parse_color;
use crate::store::{ColorNames, Database};

/// Only the colors that have one.
#[tauri::command(async)]
pub fn get_color_names<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
) -> Result<ColorNames, CommandError> {
    authorize(window.label())?;
    let library = &store(&database)?.library;
    Ok(library.color_names().map_err(|error| error.code())?)
}

/// Answers with every name. A name with only spaces takes it away.
#[tauri::command(async)]
pub fn set_color_name<R: Runtime>(
    window: WebviewWindow<R>,
    database: State<'_, Database>,
    color: String,
    name: String,
) -> Result<ColorNames, CommandError> {
    authorize(window.label())?;
    let color = parse_color(&color)?;
    let name = check_color_name(&name)?;
    let library = &store(&database)?.library;
    let saved = library.set_color_name(color, name.as_deref());
    saved.map_err(|error| error.code())?;
    Ok(library.color_names().map_err(|error| error.code())?)
}
