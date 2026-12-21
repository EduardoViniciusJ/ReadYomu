//! Where the app keeps its data: given by `--data-dir`, or the same folder Tauri
//! uses for the app on each system.

use std::{ffi::OsString, path::PathBuf};

/// Same as `readyomu_domain::APP_IDENTIFIER`: it names the app's data folder.
pub const APP_IDENTIFIER: &str = "com.readyomu.desktop";

pub const USAGE: &str = "usage: readyomu-mcp [--data-dir <folder>]";

/// The folder given on the command line (`args` without the program name), or
/// `None` to use the default one. Anything else is refused.
pub fn data_dir_arg(args: &[OsString]) -> Result<Option<PathBuf>, &'static str> {
    match args {
        [] => Ok(None),
        [flag, folder] if flag == "--data-dir" && !folder.is_empty() => {
            Ok(Some(PathBuf::from(folder)))
        }
        _ => Err(USAGE),
    }
}

/// The app's data folder on `os` (`std::env::consts::OS`), from the variables of
/// the environment.
pub fn default_data_dir(os: &str, var: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    let given = |name: &str| {
        var(name)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    };
    // The XDG rule: a relative value is ignored. Checked by hand, because this
    // also runs in the tests of other systems.
    let xdg = || given("XDG_DATA_HOME").filter(|path| path.to_string_lossy().starts_with('/'));
    let base = match os {
        "windows" => given("APPDATA")?,
        "macos" => given("HOME")?.join("Library").join("Application Support"),
        _ => xdg().or_else(|| Some(given("HOME")?.join(".local").join("share")))?,
    };
    Some(base.join(APP_IDENTIFIER))
}
