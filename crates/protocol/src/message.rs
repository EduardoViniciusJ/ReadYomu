use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{PROTOCOL_VERSION, ProtocolError};

/// What the sidecar sends.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum ToApp {
    /// The first message of every connection.
    Hello {
        protocol: u32,
        token: String,
    },
    Call {
        id: u64,
        tool: Tool,
    },
}

/// The tools the app answers. Each one only reads or writes ReadYomu data, of
/// the book open in the reader. The app checks every argument.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "name",
    content = "args",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum Tool {
    GetCurrentBook,
    GetCurrentPosition,
    /// `cursor`: the character to go on from, as a previous answer gave it.
    ReadCurrentPage {
        cursor: Option<u32>,
    },
    GetSelection,
    SearchBook {
        query: String,
        cursor: Option<String>,
    },
    /// `chapter` counts from 1; `None` is the one being read.
    ReadChapter {
        chapter: Option<u32>,
        cursor: Option<u32>,
    },
    /// `cursor`: the item to go on from.
    ListHighlights {
        cursor: Option<u32>,
    },
    ListNotes {
        cursor: Option<u32>,
    },
    /// The text of the last reading session. `cursor`: as a previous answer gave it.
    ReadLastSession {
        cursor: Option<String>,
    },
    /// A tool that writes names the book it means: the user may have opened another
    /// one since. Nothing deletes.
    CreateNote {
        book_id: String,
        body: String,
    },
    EditNote {
        book_id: String,
        id: String,
        body: String,
    },
    /// Of the text selected in the reader.
    CreateHighlight {
        book_id: String,
        color: String,
        note: Option<String>,
    },
    /// Of a passage of the book, found by its text, its chapter (from 1) or, in a PDF,
    /// its page (from 1). `occurrence` counts from 1 the places with the same text.
    HighlightPassage {
        book_id: String,
        text: Option<String>,
        until: Option<String>,
        chapter: Option<u32>,
        page: Option<u32>,
        occurrence: Option<u32>,
        color: Option<String>,
        note: Option<String>,
    },
    /// `None` leaves the color or the note as it is.
    EditHighlight {
        book_id: String,
        id: String,
        color: Option<String>,
        note: Option<String>,
    },
    /// The cards and the arrows of the canvas of the open book. `cursor`: the item to go
    /// on from.
    ReadCanvas {
        cursor: Option<u32>,
    },
    /// The app chooses where it goes. `quote` is the passage it leads to, found as in
    /// `HighlightPassage`; `from` is the card an arrow comes from, with `label` on it.
    CreateCanvasCard {
        book_id: String,
        text: String,
        quote: Option<String>,
        chapter: Option<u32>,
        page: Option<u32>,
        occurrence: Option<u32>,
        from: Option<String>,
        label: Option<String>,
    },
    LinkCanvasCards {
        book_id: String,
        from: String,
        to: String,
        label: Option<String>,
    },
    /// Only the cards the AI made and the user did not move.
    ArrangeCanvas {
        book_id: String,
    },
    /// The memory of the open book, and the one about the user.
    ReadMemory {
        book_id: String,
    },
    /// `replaces`: the id of the item of this book that the text takes the place of.
    SaveBookMemory {
        book_id: String,
        text: String,
        replaces: Option<String>,
    },
    /// It waits for the user: no message accepts it.
    SaveUserMemory {
        book_id: String,
        text: String,
    },
}

/// What the app sends.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum FromApp {
    /// The hello was accepted.
    Welcome,
    /// The connection ends: `code` says why.
    Refused {
        code: String,
    },
    Result {
        id: u64,
        value: Value,
    },
    Error {
        id: u64,
        code: String,
    },
}

/// Accepts only a hello of this protocol with the token of this run of the app.
pub fn check_hello(message: &ToApp, token: &str) -> Result<(), ProtocolError> {
    let ToApp::Hello {
        protocol,
        token: given,
    } = message
    else {
        return Err(ProtocolError::Unauthorized);
    };
    if *protocol != PROTOCOL_VERSION {
        return Err(ProtocolError::UnsupportedProtocol);
    }
    if !same_token(token, given) {
        return Err(ProtocolError::Unauthorized);
    }
    Ok(())
}

/// Compares in a time that does not depend on where the tokens differ.
pub fn same_token(expected: &str, given: &str) -> bool {
    let (expected, given) = (expected.as_bytes(), given.as_bytes());
    if expected.is_empty() || expected.len() != given.len() {
        return false;
    }
    let differences = expected
        .iter()
        .zip(given)
        .fold(0, |all, (a, b)| all | (a ^ b));
    differences == 0
}
