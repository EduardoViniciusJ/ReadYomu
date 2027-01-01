//! The local channel the readyomu-mcp sidecar uses to ask the app: a named pipe
//! (Windows) or a Unix socket, never a network port. Only who has the token of
//! this run, written in a file only the user can read, gets answers.

pub mod canvas;
mod context;
mod last_session;
mod listener;
mod lists;
pub mod memory;
pub mod passage;
mod reading;
mod scanned;
mod session;
pub mod tools;
pub mod writing;

use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};

use readyomu_protocol::{Connection, PROTOCOL_VERSION, TOKEN_BYTES, Tool, connection_file};
use serde_json::Value;
use tokio::{runtime::Handle, task::JoinHandle, task::JoinSet};

use listener::Listener;

/// Answers one tool call; the error is a stable code.
pub type Handler = Arc<dyn Fn(Tool) -> Result<Value, &'static str> + Send + Sync>;

/// Sidecars connected at the same time. AI CLIs open one per session.
const MAX_CONNECTIONS: usize = 8;
/// After a failed accept, before the next one.
const RETRY: Duration = Duration::from_millis(100);

/// The channel while the app runs.
pub struct McpBridge {
    file: PathBuf,
    task: Mutex<Option<JoinHandle<()>>>,
}

impl McpBridge {
    /// Opens the channel and only then writes the connection file with a new token.
    pub fn start(runtime: &Handle, data_dir: &Path, handler: Handler) -> io::Result<Self> {
        let file = connection_file(data_dir);
        private_dir(file.parent().unwrap_or(data_dir))?;
        let address = address(data_dir)?;
        let listener = {
            let _inside = runtime.enter();
            Listener::bind(&address)?
        };
        let token: Arc<str> = random_hex(TOKEN_BYTES)?.into();
        let connection = Connection {
            protocol: PROTOCOL_VERSION,
            address,
            token: token.to_string(),
        };
        write_private(&file, &serde_json::to_vec(&connection)?)?;
        let task = runtime.spawn(accept(listener, token, handler));
        Ok(Self {
            file,
            task: Mutex::new(Some(task)),
        })
    }

    /// Removes the connection file and closes the channel and its connections.
    pub fn stop(&self) {
        let _ = fs::remove_file(&self.file);
        let task = self
            .task
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take();
        if let Some(task) = task {
            task.abort();
        }
    }
}

/// Each connection runs in the set: when the loop ends, they end with it.
async fn accept(mut listener: Listener, token: Arc<str>, handler: Handler) {
    let mut sessions = JoinSet::new();
    loop {
        while sessions.try_join_next().is_some() {}
        if sessions.len() >= MAX_CONNECTIONS {
            sessions.join_next().await;
            continue;
        }
        match listener.accept().await {
            Ok(stream) => {
                sessions.spawn(session::serve(stream, token.clone(), handler.clone()));
            }
            Err(_) => tokio::time::sleep(RETRY).await,
        }
    }
}

#[cfg(windows)]
fn address(_data_dir: &Path) -> io::Result<String> {
    Ok(readyomu_protocol::pipe_name(&random_hex(16)?))
}

#[cfg(unix)]
fn address(data_dir: &Path) -> io::Result<String> {
    let path = readyomu_protocol::socket_path(data_dir);
    let path = path.to_str().ok_or(io::ErrorKind::InvalidData)?;
    Ok(path.to_owned())
}

/// From the system's secure random source.
fn random_hex(bytes: usize) -> io::Result<String> {
    let mut random = vec![0; bytes];
    getrandom::fill(&mut random).map_err(io::Error::other)?;
    Ok(random.iter().map(|byte| format!("{byte:02x}")).collect())
}

/// On Windows the folder inherits the user's own permissions from the data folder.
fn private_dir(dir: &Path) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    }
    Ok(())
}

/// Written whole or not at all, readable only by the user.
fn write_private(file: &Path, bytes: &[u8]) -> io::Result<()> {
    let part = file.with_extension("json.part");
    let _ = fs::remove_file(&part);
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut out = options.open(&part)?;
    out.write_all(bytes)?;
    out.sync_all()?;
    drop(out);
    fs::rename(&part, file)
}
