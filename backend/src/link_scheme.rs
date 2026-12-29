//! Tells Windows that `readyomu://` links belong to this program, for this user only.

use std::path::Path;

use readyomu_domain::{APP_IDENTIFIER, BOOK_LINK_SCHEME};
use tauri::{AppHandle, Runtime};

const CLASS: &str = r"Software\Classes\readyomu";
const ICON: &str = r"Software\Classes\readyomu\DefaultIcon";
const COMMAND: &str = r"Software\Classes\readyomu\shell\open\command";

/// One value of the registry, under the classes of the user.
#[derive(Debug, PartialEq, Eq)]
pub struct Entry {
    pub key: &'static str,
    /// Empty for the default value of the key.
    pub name: &'static str,
    pub value: String,
}

/// Only the app the user installed may take the links: never a debug build nor a test
/// build, which has an identifier of its own.
pub fn should_register(debug: bool, identifier: &str) -> bool {
    !debug && identifier == APP_IDENTIFIER
}

/// What makes the system open `exe` with a link.
pub fn entries(exe: &Path) -> Vec<Entry> {
    let exe = format!("\"{}\"", exe.display());
    let entry = |key, name, value| Entry { key, name, value };
    vec![
        entry(CLASS, "", "URL:ReadYomu".to_owned()),
        // Its presence, even empty, is what makes the class a link scheme.
        entry(CLASS, "URL Protocol", String::new()),
        entry(ICON, "", format!("{exe},0")),
        entry(COMMAND, "", format!("{exe} \"%1\"")),
    ]
}

/// Written at each start, so the links follow the program if it moves. Best effort: the
/// app works without them.
pub fn register<R: Runtime>(app: &AppHandle<R>) {
    debug_assert!(CLASS.ends_with(BOOK_LINK_SCHEME));
    if !should_register(cfg!(debug_assertions), &app.config().identifier) {
        return;
    }
    if let Ok(exe) = std::env::current_exe() {
        write(&entries(&exe));
    }
}

#[cfg(windows)]
fn write(entries: &[Entry]) {
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};

    let user = RegKey::predef(HKEY_CURRENT_USER);
    for entry in entries {
        if let Ok((key, _)) = user.create_subkey(entry.key) {
            let _ = key.set_value(entry.name, &entry.value);
        }
    }
}

#[cfg(not(windows))]
fn write(_entries: &[Entry]) {}
