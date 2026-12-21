use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// What the app writes for the sidecar, in a file only the user can read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Connection {
    pub protocol: u32,
    /// The pipe name or the socket path.
    pub address: String,
    /// New on every run of the app.
    pub token: String,
}

/// Where the app writes the `Connection`, inside its data folder.
pub fn connection_file(data_dir: &Path) -> PathBuf {
    data_dir.join("mcp").join("connection.json")
}

/// The socket, in a folder only the user can open.
#[cfg(unix)]
pub fn socket_path(data_dir: &Path) -> PathBuf {
    data_dir.join("mcp").join("readyomu.sock")
}

/// Every pipe of the app starts like this: always on this computer (`.`).
#[cfg(windows)]
pub const PIPE_PREFIX: &str = r"\\.\pipe\readyomu-";
/// 16 random bytes.
#[cfg(windows)]
pub const PIPE_RANDOM_HEX: usize = 32;

/// A pipe name with a random part, so no other program can guess it first.
#[cfg(windows)]
pub fn pipe_name(random_hex: &str) -> String {
    format!("{PIPE_PREFIX}{random_hex}")
}

/// Whether `address` can be the app's: a local pipe of the app, or the socket
/// in the data folder. A changed file must never send the token elsewhere.
pub fn address_is_safe(data_dir: &Path, address: &str) -> bool {
    is_ours(data_dir, address)
}

/// The prefix, then exactly the random part of `pipe_name`.
#[cfg(windows)]
fn is_ours(_data_dir: &Path, address: &str) -> bool {
    let Some(random) = address.strip_prefix(PIPE_PREFIX) else {
        return false;
    };
    random.len() == PIPE_RANDOM_HEX && random.bytes().all(|byte| byte.is_ascii_hexdigit())
}

#[cfg(unix)]
fn is_ours(data_dir: &Path, address: &str) -> bool {
    Path::new(address) == socket_path(data_dir)
}
