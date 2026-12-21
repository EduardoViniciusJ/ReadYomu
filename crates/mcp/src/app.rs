//! The client side of the channel to the app: one connection per tool call, so
//! an app that restarted (with a new token) is found again.

use std::{fs, io, path::Path, time::Duration};

use readyomu_protocol::{
    Connection, FromApp, MAX_REQUEST_BYTES, MAX_RESPONSE_BYTES, PROTOCOL_VERSION, ProtocolError,
    ToApp, Tool, address_is_safe, connection_file, decode, encode, read_line,
};
use serde_json::Value;
use tokio::io::{AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};

/// The app is closed, or its channel is gone.
pub const APP_NOT_RUNNING: &str = "app_not_running";
/// The app took too long.
pub const APP_NOT_RESPONDING: &str = "app_not_responding";
/// The connection file points somewhere that is not the app's.
pub const INVALID_CONNECTION: &str = "invalid_connection";

/// A whole call, from reading the file to the answer.
const CALL_TIMEOUT: Duration = Duration::from_secs(15);
/// Real files have about 200 bytes.
const MAX_CONNECTION_FILE: u64 = 4 * 1024;

#[cfg(windows)]
pub type Stream = tokio::net::windows::named_pipe::NamedPipeClient;
#[cfg(unix)]
pub type Stream = tokio::net::UnixStream;

/// Asks the app; the error is the stable code of what went wrong.
pub async fn call(data_dir: &Path, tool: Tool) -> Result<Value, String> {
    let asked = tokio::time::timeout(CALL_TIMEOUT, ask(data_dir, tool)).await;
    asked.unwrap_or_else(|_| Err(APP_NOT_RESPONDING.into()))
}

async fn ask(data_dir: &Path, tool: Tool) -> Result<Value, String> {
    let connection = read_connection(data_dir)?;
    let stream = connect(&connection.address).await;
    let stream = stream.map_err(|_| APP_NOT_RUNNING.to_string())?;
    exchange(stream, &connection.token, tool).await
}

/// The connection the app wrote, if it can be trusted. No file: the app is closed.
pub fn read_connection(data_dir: &Path) -> Result<Connection, String> {
    let file = connection_file(data_dir);
    let not_running = |_| APP_NOT_RUNNING.to_string();
    let size = fs::metadata(&file).map_err(not_running)?.len();
    if size > MAX_CONNECTION_FILE {
        return Err(INVALID_CONNECTION.into());
    }
    let bytes = fs::read(&file).map_err(not_running)?;
    let connection = serde_json::from_slice(&bytes);
    let connection: Connection = connection.map_err(|_| INVALID_CONNECTION.to_string())?;
    if connection.protocol != PROTOCOL_VERSION {
        return Err(ProtocolError::UnsupportedProtocol.code().into());
    }
    if !address_is_safe(data_dir, &connection.address) {
        return Err(INVALID_CONNECTION.into());
    }
    Ok(connection)
}

/// Connects to the address of a `Connection`. Only on this computer.
pub async fn connect(address: &str) -> io::Result<Stream> {
    connect_to(address).await
}

#[cfg(windows)]
async fn connect_to(address: &str) -> io::Result<Stream> {
    use tokio::net::windows::named_pipe::ClientOptions;
    /// The pipe has no free instance yet (`ERROR_PIPE_BUSY`).
    const PIPE_BUSY: i32 = 231;
    let mut tries = 0;
    loop {
        match ClientOptions::new().open(address) {
            Err(error) if error.raw_os_error() == Some(PIPE_BUSY) && tries < 20 => {
                tries += 1;
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            opened => return opened,
        }
    }
}

#[cfg(unix)]
async fn connect_to(address: &str) -> io::Result<Stream> {
    tokio::net::UnixStream::connect(address).await
}

/// Says hello with `token`, calls `tool` and returns the answer.
pub async fn exchange<S: AsyncRead + AsyncWrite + Unpin>(
    stream: S,
    token: &str,
    tool: Tool,
) -> Result<Value, String> {
    let (read, mut write) = tokio::io::split(stream);
    let mut read = BufReader::new(read);
    let hello = ToApp::Hello {
        protocol: PROTOCOL_VERSION,
        token: token.into(),
    };
    send(&mut write, &hello).await?;
    match receive(&mut read).await? {
        FromApp::Welcome => {}
        FromApp::Refused { code } => return Err(code),
        _ => return Err(ProtocolError::Malformed.code().into()),
    }
    send(&mut write, &ToApp::Call { id: 1, tool }).await?;
    match receive(&mut read).await? {
        FromApp::Result { id: 1, value } => Ok(value),
        FromApp::Error { id: 1, code } | FromApp::Refused { code } => Err(code),
        _ => Err(ProtocolError::Malformed.code().into()),
    }
}

async fn send<W: AsyncWrite + Unpin>(write: &mut W, message: &ToApp) -> Result<(), String> {
    let line = encode(message, MAX_REQUEST_BYTES).map_err(|error| error.code().to_string())?;
    let sent = write.write_all(&line).await;
    sent.map_err(|_| ProtocolError::ConnectionLost.code().into())
}

async fn receive<R: AsyncRead + Unpin>(read: &mut BufReader<R>) -> Result<FromApp, String> {
    let line = read_line(read, MAX_RESPONSE_BYTES).await;
    let line = line.map_err(|error| error.code().to_string())?;
    let line = line.ok_or(ProtocolError::ConnectionLost.code())?;
    decode(&line).map_err(|error| error.code().into())
}
