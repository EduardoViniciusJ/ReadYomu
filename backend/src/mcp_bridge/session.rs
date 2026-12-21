//! One connection of the sidecar: the hello with the token, then tool calls.
//! Anything unexpected gets a code and ends the connection.

use std::{io, sync::Arc, time::Duration};

use readyomu_protocol::{
    FromApp, MAX_REQUEST_BYTES, MAX_RESPONSE_BYTES, ProtocolError, ToApp, Tool, check_hello,
    decode, encode, read_line,
};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};

use super::Handler;

/// The sidecar says hello right after connecting.
const HELLO_TIMEOUT: Duration = Duration::from_secs(5);
/// A quiet connection is closed, so it does not hold a place.
const IDLE_TIMEOUT: Duration = Duration::from_secs(60);
/// After a refusal, what the sidecar still sends is read and dropped for a
/// moment, so the refusal arrives before the connection closes.
const LINGER: Duration = Duration::from_secs(1);
const LINGER_BYTES: u64 = 1024 * 1024;

pub async fn serve<S: AsyncRead + AsyncWrite + Unpin>(
    stream: S,
    token: Arc<str>,
    handler: Handler,
) {
    let (read, mut write) = tokio::io::split(stream);
    let mut read = BufReader::new(read);
    let refused = match hello(&mut read, &token).await {
        Ok(()) => calls(&mut read, &mut write, &handler).await,
        Err(error) => Err(error),
    };
    if let Err(error) = refused {
        refuse(&mut read, &mut write, error).await;
    }
}

async fn hello<R: AsyncRead + Unpin>(
    read: &mut BufReader<R>,
    token: &str,
) -> Result<(), ProtocolError> {
    let line = next_line(read, HELLO_TIMEOUT).await?;
    let line = line.ok_or(ProtocolError::ConnectionLost)?;
    check_hello(&decode(&line)?, token)
}

/// Answers calls until the sidecar closes. A failed write ends it quietly.
async fn calls<R, W>(
    read: &mut BufReader<R>,
    write: &mut W,
    handler: &Handler,
) -> Result<(), ProtocolError>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    if send(write, &FromApp::Welcome).await.is_err() {
        return Ok(());
    }
    while let Some(line) = next_line(read, IDLE_TIMEOUT).await? {
        let ToApp::Call { id, tool } = decode(&line)? else {
            return Err(ProtocolError::Malformed);
        };
        if send(write, &answer(id, tool, handler).await).await.is_err() {
            return Ok(());
        }
    }
    Ok(())
}

/// The tools read the databases, so they run on the threads made for blocking.
async fn answer(id: u64, tool: Tool, handler: &Handler) -> FromApp {
    let handler = handler.clone();
    let answered = tokio::task::spawn_blocking(move || handler(tool)).await;
    match answered {
        Ok(Ok(value)) => FromApp::Result { id, value },
        Ok(Err(code)) => FromApp::Error {
            id,
            code: code.into(),
        },
        Err(_) => FromApp::Error {
            id,
            code: "state_unavailable".into(),
        },
    }
}

async fn next_line<R: AsyncRead + Unpin>(
    read: &mut BufReader<R>,
    timeout: Duration,
) -> Result<Option<Vec<u8>>, ProtocolError> {
    let line = tokio::time::timeout(timeout, read_line(read, MAX_REQUEST_BYTES)).await;
    line.unwrap_or(Err(ProtocolError::ConnectionLost))
}

/// An answer too long for one line becomes an error with the same id.
async fn send<W: AsyncWrite + Unpin>(write: &mut W, message: &FromApp) -> io::Result<()> {
    let line = match encode(message, MAX_RESPONSE_BYTES) {
        Ok(line) => line,
        Err(error) => {
            encode(&instead(message, error), MAX_RESPONSE_BYTES).map_err(io::Error::other)?
        }
    };
    write.write_all(&line).await?;
    write.flush().await
}

fn instead(message: &FromApp, error: ProtocolError) -> FromApp {
    let code = error.code().into();
    match message {
        FromApp::Result { id, .. } | FromApp::Error { id, .. } => FromApp::Error { id: *id, code },
        _ => FromApp::Refused { code },
    }
}

/// Sends the reason, unless the sidecar is already gone.
async fn refuse<R, W>(read: &mut BufReader<R>, write: &mut W, error: ProtocolError)
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    if error == ProtocolError::ConnectionLost {
        return;
    }
    let code = error.code().into();
    if send(write, &FromApp::Refused { code }).await.is_err() {
        return;
    }
    let _ = write.shutdown().await;
    let mut rest = read.take(LINGER_BYTES);
    let _ = tokio::time::timeout(LINGER, tokio::io::copy(&mut rest, &mut tokio::io::sink())).await;
}
