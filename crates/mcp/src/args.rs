//! Where the app keeps its data: given by `--data-dir`, or the same folder Tauri
//! uses for the app on each system.

use std::{
    ffi::OsString,
    path::{Path, PathBuf},
};

/// Same as `readyomu_domain::APP_IDENTIFIER`: it names the app's data folder.
pub const APP_IDENTIFIER: &str = "com.readyomu.desktop";

pub const USAGE: &str = "usage: readyomu-mcp [--data-dir <folder>]";

/// The folder given on the command line (`args` without the program name), or
/// `None` to use the default one. Anything else is refused.
pub fn data_dir_arg(args: &[OsString]) -> Result<Option<PathBuf>, &'static str> {
    let _ = args;
    Ok(None)
}

/// The app's data folder on `os` (`std::env::consts::OS`), from the variables of
/// the environment.
pub fn default_data_dir(os: &str, var: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    let _ = (os, var, Path::new(APP_IDENTIFIER));
    None
}
