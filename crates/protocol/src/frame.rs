use serde::{Serialize, de::DeserializeOwned};
use tokio::io::{AsyncBufRead, AsyncBufReadExt};

use crate::ProtocolError;

/// The message as one line ending in `\n`, if it fits in `limit` bytes without it.
pub fn encode<T: Serialize>(message: &T, limit: usize) -> Result<Vec<u8>, ProtocolError> {
    let mut line = serde_json::to_vec(message).map_err(|_| ProtocolError::Malformed)?;
    if line.len() > limit {
        return Err(ProtocolError::TooLarge);
    }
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
    let mut line = Vec::new();
    loop {
        let buffer = reader.fill_buf().await;
        let buffer = buffer.map_err(|_| ProtocolError::ConnectionLost)?;
        if buffer.is_empty() {
            return match line.is_empty() {
                true => Ok(None),
                false => Err(ProtocolError::ConnectionLost),
            };
        }
        let end = buffer.iter().position(|&byte| byte == b'\n');
        let part = &buffer[..end.unwrap_or(buffer.len())];
        if line.len() + part.len() > limit {
            return Err(ProtocolError::TooLarge);
        }
        line.extend_from_slice(part);
        let used = part.len() + usize::from(end.is_some());
        reader.consume(used);
        if end.is_some() {
            return Ok(Some(line));
        }
    }
}
