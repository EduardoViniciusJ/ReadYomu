/// Why a message was refused. The code is sent as is, so never rename one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProtocolError {
    /// Not JSON, or not a message of this protocol.
    Malformed,
    /// A line over its limit.
    TooLarge,
    /// No hello, or a hello with the wrong token.
    Unauthorized,
    /// A hello of another protocol version.
    UnsupportedProtocol,
    /// The other side went away in the middle of a message.
    ConnectionLost,
}

impl ProtocolError {
    pub const fn code(self) -> &'static str {
        match self {
            Self::Malformed => "malformed_message",
            Self::TooLarge => "message_too_large",
            Self::Unauthorized => "unauthorized",
            Self::UnsupportedProtocol => "unsupported_protocol",
            Self::ConnectionLost => "connection_lost",
        }
    }
}

impl std::fmt::Display for ProtocolError {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(self.code())
    }
}

impl std::error::Error for ProtocolError {}
