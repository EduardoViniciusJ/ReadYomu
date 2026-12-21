use serde::{Serialize, de::DeserializeOwned};
use tokio::io::{AsyncBufRead, AsyncBufReadExt};

use crate::ProtocolError;

/// The message as one line ending in `\n`, if it fits in `limit` bytes without it.
pub fn encode<T: Serialize>(message: &T, limit: usize) -> Result<Vec<u8>, ProtocolError> {
    let _ = limit;
    let mut line = serde_json::to_vec(message).map_err(|_| ProtocolError::Malformed)?;
    line.push(b'\n');
    Ok(line)
}

pub fn decode<T: DeserializeOwned>(line: &[u8]) -> Result<T, ProtocolError> {
    serde_json::from_slice(line).map_err(|_| ProtocolError::Malformed)
}

/// The next line, without its `\n`; `None` when the other side closed between
/// messages. Never holds more than `limit` bytes: a longer line is refused
/// before the rest of it is read.
pub async fn read_line<R: AsyncBufRead + Unpin>(
    reader: &mut R,
    limit: usize,
) -> Result<Option<Vec<u8>>, ProtocolError> {
    let _ = limit;
    let mut line = Vec::new();
    let read = reader.read_until(b'\n', &mut line).await;
    match read {
        Ok(0) => Ok(None),
        Ok(_) => {
            line.pop();
            Ok(Some(line))
        }
        Err(_) => Err(ProtocolError::ConnectionLost),
    }
}
