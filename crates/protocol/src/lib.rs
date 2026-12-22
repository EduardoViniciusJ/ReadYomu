//! Messages exchanged between the ReadYomu app and the readyomu-mcp sidecar.
//!
//! One JSON message per line, over a named pipe (Windows) or a Unix socket.
//! The sidecar first says hello with the token of this run of the app; only
//! then may it call tools. There is no network port.

mod connection;
mod error;
mod frame;
mod message;
mod text;

#[cfg(unix)]
pub use connection::socket_path;
pub use connection::{Connection, address_is_safe, connection_file};
#[cfg(windows)]
pub use connection::{PIPE_PREFIX, pipe_name};
pub use error::ProtocolError;
pub use frame::{decode, encode, read_line};
pub use message::{FromApp, ToApp, Tool, check_hello, same_token};
pub use text::{Piece, piece};

/// Bumped on any breaking change to the app ↔ sidecar messages.
pub const PROTOCOL_VERSION: u32 = 2;
/// Longest line the sidecar may send, without the `\n`.
pub const MAX_REQUEST_BYTES: usize = 64 * 1024;
/// Longest line the app may send. 20,000 characters fit even with JSON escapes.
pub const MAX_RESPONSE_BYTES: usize = 256 * 1024;
/// Most characters of book text in one answer; the rest comes in a next call.
pub const MAX_RESPONSE_CHARS: usize = 20_000;
/// Random bytes of the token; it travels as hex.
pub const TOKEN_BYTES: usize = 32;
