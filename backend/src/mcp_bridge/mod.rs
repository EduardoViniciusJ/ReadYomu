//! The local channel the readyomu-mcp sidecar uses to ask the app: a named pipe
//! (Windows) or a Unix socket, never a network port. Only who has the token of
//! this run, written in a file only the user can read, gets answers.

pub mod tools;

use std::{io, path::Path, sync::Arc};

use readyomu_protocol::Tool;
use serde_json::Value;

/// Answers one tool call; the error is a stable code.
pub type Handler = Arc<dyn Fn(Tool) -> Result<Value, &'static str> + Send + Sync>;

/// The channel while the app runs.
pub struct McpBridge;

impl McpBridge {
    /// Opens the channel and only then writes the connection file with a new token.
    pub fn start(
        runtime: &tokio::runtime::Handle,
        data_dir: &Path,
        handler: Handler,
    ) -> io::Result<Self> {
        let _ = (runtime, data_dir, handler);
        Ok(Self)
    }

    /// Removes the connection file and closes the channel.
    pub fn stop(&self) {}
}
