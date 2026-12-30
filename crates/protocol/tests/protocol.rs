//! The rules of the app ↔ sidecar messages: token, malformed messages and limits.

use std::path::Path;

use readyomu_protocol::{
    Connection, FromApp, MAX_REQUEST_BYTES, MAX_RESPONSE_CHARS, PROTOCOL_VERSION, Piece,
    ProtocolError, ToApp, Tool, address_is_safe, check_hello, connection_file, decode, encode,
    piece, read_line, same_token,
};
use serde_json::json;
use tokio::io::{AsyncReadExt, BufReader};

const TOKEN: &str = "6f1d0c3b9a8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a392817061234";

fn hello(protocol: u32, token: &str) -> ToApp {
    ToApp::Hello {
        protocol,
        token: token.into(),
    }
}

#[test]
fn hello_with_the_token_of_this_run_is_accepted() {
    assert_eq!(check_hello(&hello(PROTOCOL_VERSION, TOKEN), TOKEN), Ok(()));
}

#[test]
fn a_wrong_token_is_refused() {
    let wrong = TOKEN.replace('6', "7");
    let shorter = &TOKEN[..TOKEN.len() - 1];
    let longer = format!("{TOKEN}0");
    for token in [wrong.as_str(), shorter, longer.as_str(), "", " "] {
        let refused = check_hello(&hello(PROTOCOL_VERSION, token), TOKEN);
        assert_eq!(refused, Err(ProtocolError::Unauthorized), "token {token:?}");
    }
}

#[test]
fn an_empty_expected_token_accepts_nothing() {
    assert!(!same_token("", ""));
    assert_eq!(
        check_hello(&hello(PROTOCOL_VERSION, ""), ""),
        Err(ProtocolError::Unauthorized)
    );
}

#[test]
fn tokens_are_compared_whole() {
    assert!(same_token(TOKEN, TOKEN));
    assert!(!same_token(TOKEN, &TOKEN.to_uppercase()));
    assert!(!same_token("abc", "abd"));
    assert!(!same_token("abc", "ab"));
}

#[test]
fn another_protocol_version_is_refused() {
    let refused = check_hello(&hello(PROTOCOL_VERSION + 1, TOKEN), TOKEN);
    assert_eq!(refused, Err(ProtocolError::UnsupportedProtocol));
}

#[test]
fn a_call_before_the_hello_is_unauthorized() {
    let call = ToApp::Call {
        id: 1,
        tool: Tool::GetCurrentBook,
    };
    assert_eq!(check_hello(&call, TOKEN), Err(ProtocolError::Unauthorized));
}

#[test]
fn messages_have_a_stable_wire_format() {
    let line = |message: &ToApp| String::from_utf8(encode(message, 1024).unwrap()).unwrap();
    assert_eq!(
        line(&hello(1, "ab")),
        "{\"hello\":{\"protocol\":1,\"token\":\"ab\"}}\n"
    );
    let call = ToApp::Call {
        id: 7,
        tool: Tool::GetCurrentBook,
    };
    assert_eq!(
        line(&call),
        "{\"call\":{\"id\":7,\"tool\":{\"name\":\"get_current_book\"}}}\n"
    );
    let welcome = encode(&FromApp::Welcome, 1024).unwrap();
    assert_eq!(welcome, b"\"welcome\"\n");
}

#[test]
fn malformed_messages_are_refused() {
    let lines: [&[u8]; 8] = [
        b"",
        b"{",
        b"not json",
        b"{\"hello\":{\"protocol\":1,\"token\":\"a\",\"extra\":1}}",
        b"{\"call\":{\"id\":1,\"tool\":\"delete_everything\"}}",
        b"{\"call\":{\"id\":-1,\"tool\":\"get_current_book\"}}",
        b"{\"shutdown\":{}}",
        b"[1,2,3]",
    ];
    for line in lines {
        let decoded = decode::<ToApp>(line);
        assert_eq!(
            decoded,
            Err(ProtocolError::Malformed),
            "{}",
            String::from_utf8_lossy(line)
        );
    }
}

#[test]
fn a_message_over_the_limit_is_not_encoded() {
    let big = hello(1, &"a".repeat(100));
    assert_eq!(encode(&big, 50), Err(ProtocolError::TooLarge));
    let fits = encode(&big, 200).unwrap();
    assert!(fits.len() <= 201);
}

#[tokio::test]
async fn lines_are_read_one_by_one() {
    let mut reader = BufReader::new(&b"{\"a\":1}\n\"welcome\"\n"[..]);
    let first = read_line(&mut reader, 64).await.unwrap();
    assert_eq!(first.as_deref(), Some(&b"{\"a\":1}"[..]));
    let second = read_line(&mut reader, 64).await.unwrap();
    assert_eq!(second.as_deref(), Some(&b"\"welcome\""[..]));
    assert_eq!(read_line(&mut reader, 64).await, Ok(None));
}

#[tokio::test]
async fn a_line_over_the_limit_is_refused_without_reading_it_all() {
    // Endless bytes with no line break: an unbounded read would never return.
    let mut endless = BufReader::new(tokio::io::repeat(b'a'));
    let read = read_line(&mut endless, MAX_REQUEST_BYTES).await;
    assert_eq!(read, Err(ProtocolError::TooLarge));
}

#[tokio::test]
async fn a_line_of_exactly_the_limit_is_read() {
    let mut bytes = vec![b'a'; 100];
    bytes.push(b'\n');
    let mut reader = BufReader::new(&bytes[..]);
    let line = read_line(&mut reader, 100).await.unwrap().unwrap();
    assert_eq!(line.len(), 100);
}

#[tokio::test]
async fn the_rest_of_a_refused_line_stays_unread() {
    let bytes = [vec![b'a'; 10], b"\nrest".to_vec()].concat();
    let mut reader = BufReader::with_capacity(4, &bytes[..]);
    assert_eq!(
        read_line(&mut reader, 5).await,
        Err(ProtocolError::TooLarge)
    );
    let mut rest = Vec::new();
    reader.read_to_end(&mut rest).await.unwrap();
    assert!(rest.len() > 5, "read too much: {} bytes left", rest.len());
}

#[tokio::test]
async fn a_line_cut_by_the_end_of_the_stream_is_lost() {
    let mut reader = BufReader::new(&b"{\"half"[..]);
    let read = read_line(&mut reader, 64).await;
    assert_eq!(read, Err(ProtocolError::ConnectionLost));
}

#[test]
fn a_long_text_comes_in_pieces_of_twenty_thousand_characters() {
    assert_eq!(MAX_RESPONSE_CHARS, 20_000);
    let text = "é".repeat(MAX_RESPONSE_CHARS + 5);
    let first = piece(&text, 0, MAX_RESPONSE_CHARS);
    assert_eq!(first.text.chars().count(), MAX_RESPONSE_CHARS);
    assert_eq!(first.next, Some(MAX_RESPONSE_CHARS));
    let last = piece(&text, MAX_RESPONSE_CHARS, MAX_RESPONSE_CHARS);
    assert_eq!(
        last,
        Piece {
            text: "ééééé",
            next: None
        }
    );
}

#[test]
fn a_piece_never_cuts_a_character_in_half() {
    let text = "a🦀b🦀c";
    assert_eq!(
        piece(text, 0, 2),
        Piece {
            text: "a🦀",
            next: Some(2)
        }
    );
    assert_eq!(
        piece(text, 2, 2),
        Piece {
            text: "b🦀",
            next: Some(4)
        }
    );
    assert_eq!(
        piece(text, 4, 2),
        Piece {
            text: "c",
            next: None
        }
    );
}

#[test]
fn a_piece_past_the_end_is_empty() {
    assert_eq!(
        piece("abc", 3, 10),
        Piece {
            text: "",
            next: None
        }
    );
    assert_eq!(
        piece("abc", 99, 10),
        Piece {
            text: "",
            next: None
        }
    );
    assert_eq!(
        piece("abc", 0, 3),
        Piece {
            text: "abc",
            next: None
        }
    );
}

#[test]
fn the_connection_file_is_in_the_data_folder() {
    let dir = Path::new("data");
    assert_eq!(
        connection_file(dir),
        dir.join("mcp").join("connection.json")
    );
    let file = json!({ "protocol": 1, "address": "x", "token": "y" });
    let connection: Connection = serde_json::from_value(file).unwrap();
    assert_eq!(connection.token, "y");
    let extra = json!({ "protocol": 1, "address": "x", "token": "y", "more": 1 });
    assert!(serde_json::from_value::<Connection>(extra).is_err());
}

#[cfg(windows)]
#[test]
fn only_a_local_pipe_of_the_app_is_a_safe_address() {
    let dir = Path::new("data");
    let random = "0123456789abcdef0123456789abcdef";
    assert!(address_is_safe(dir, &readyomu_protocol::pipe_name(random)));
    let refused = [
        format!(r"\\server\pipe\readyomu-{random}"),
        format!(r"\\localhost\pipe\readyomu-{random}"),
        r"\\.\pipe\other".to_string(),
        r"\\.\pipe\readyomu-".to_string(),
        format!(r"\\.\pipe\readyomu-{random}\..\other"),
        format!(r"\\.\pipe\readyomu-{}", &random[1..]),
        String::new(),
    ];
    for address in refused {
        assert!(!address_is_safe(dir, &address), "{address}");
    }
}

#[cfg(unix)]
#[test]
fn only_the_socket_in_the_data_folder_is_a_safe_address() {
    let dir = Path::new("/home/ana/.local/share/com.readyomu.desktop");
    let socket = readyomu_protocol::socket_path(dir);
    assert!(address_is_safe(dir, socket.to_str().unwrap()));
    for address in ["/tmp/readyomu.sock", "", "readyomu.sock"] {
        assert!(!address_is_safe(dir, address), "{address}");
    }
}

#[test]
fn error_codes_are_stable() {
    let codes = [
        (ProtocolError::Malformed, "malformed_message"),
        (ProtocolError::TooLarge, "message_too_large"),
        (ProtocolError::Unauthorized, "unauthorized"),
        (ProtocolError::UnsupportedProtocol, "unsupported_protocol"),
        (ProtocolError::ConnectionLost, "connection_lost"),
    ];
    for (error, code) in codes {
        assert_eq!(error.code(), code);
    }
}

// --- T35: the reading tools ---

#[test]
fn the_reading_tools_are_protocol_2() {
    // The tool now carries its arguments: a sidecar of version 1 is refused.
    assert_eq!(PROTOCOL_VERSION, 2);
}

fn every_tool() -> Vec<Tool> {
    vec![
        Tool::GetCurrentBook,
        Tool::GetCurrentPosition,
        Tool::ReadCurrentPage {
            cursor: Some(20_000),
        },
        Tool::GetSelection,
        Tool::SearchBook {
            query: "capitu".into(),
            cursor: Some("3.120".into()),
        },
        Tool::ReadChapter {
            chapter: Some(2),
            cursor: None,
        },
        Tool::ListHighlights { cursor: Some(5) },
        Tool::ListNotes { cursor: None },
    ]
}

#[test]
fn every_tool_goes_and_comes_back_the_same() {
    for tool in every_tool() {
        let call = ToApp::Call {
            id: 3,
            tool: tool.clone(),
        };
        let line = encode(&call, MAX_REQUEST_BYTES).unwrap();
        let back: ToApp = decode(&line[..line.len() - 1]).unwrap();
        assert_eq!(back, call, "{tool:?}");
    }
}

#[test]
fn a_tool_with_arguments_has_a_stable_wire_format() {
    let call = ToApp::Call {
        id: 1,
        tool: Tool::ReadChapter {
            chapter: Some(2),
            cursor: Some(40),
        },
    };
    let line = String::from_utf8(encode(&call, 1024).unwrap()).unwrap();
    assert_eq!(
        line,
        "{\"call\":{\"id\":1,\"tool\":{\"name\":\"read_chapter\",\"args\":{\"chapter\":2,\"cursor\":40}}}}\n"
    );
}

#[test]
fn unknown_tools_and_arguments_are_refused() {
    let lines: [&[u8]; 4] = [
        b"{\"call\":{\"id\":1,\"tool\":{\"name\":\"create_note\"}}}",
        b"{\"call\":{\"id\":1,\"tool\":{\"name\":\"read_chapter\",\"args\":{\"path\":\"C:/\"}}}}",
        b"{\"call\":{\"id\":1,\"tool\":{\"name\":\"search_book\",\"args\":{}}}}",
        b"{\"call\":{\"id\":1,\"tool\":{\"name\":\"list_notes\",\"args\":{\"cursor\":-1}}}}",
    ];
    for line in lines {
        let decoded = decode::<ToApp>(line);
        assert_eq!(
            decoded,
            Err(ProtocolError::Malformed),
            "{}",
            String::from_utf8_lossy(line)
        );
    }
}

/// The writing tools, as the sidecar sends them.
fn writes() -> [serde_json::Value; 6] {
    [
        json!({ "name": "create_note", "args": { "book_id": "b", "body": "x" } }),
        json!({ "name": "edit_note", "args": { "book_id": "b", "id": "n", "body": "x" } }),
        json!({ "name": "create_highlight",
            "args": { "book_id": "b", "color": "blue", "note": null } }),
        json!({ "name": "highlight_passage",
            "args": { "book_id": "b", "text": "x", "until": null, "chapter": 2, "page": null,
                "occurrence": 1, "color": null, "note": "x" } }),
        json!({ "name": "edit_highlight",
            "args": { "book_id": "b", "id": "h", "color": "blue", "note": null } }),
        json!({ "name": "edit_highlight",
            "args": { "book_id": "b", "id": "h", "color": null, "note": "x" } }),
    ]
}

#[test]
fn the_writing_tools_have_a_stable_wire_format() {
    for tool in writes() {
        let line = json!({ "call": { "id": 1, "tool": tool } });
        let call = decode::<ToApp>(line.to_string().as_bytes());
        let call = call.unwrap_or_else(|error| panic!("{error}: {tool}"));
        assert_eq!(serde_json::to_value(&call).unwrap(), line);
    }
}

#[test]
fn a_writing_tool_takes_only_its_own_arguments() {
    for tool in writes() {
        for field in ["path", "source", "place"] {
            let mut extra = tool.clone();
            extra["args"][field] = json!("x");
            let line = json!({ "call": { "id": 1, "tool": extra } }).to_string();
            let decoded = decode::<ToApp>(line.as_bytes());
            assert_eq!(decoded, Err(ProtocolError::Malformed), "{line}");
        }
    }
}

#[test]
fn there_is_no_message_to_delete() {
    for name in [
        "delete_note",
        "delete_highlight",
        "delete_memory",
        "approve_user_memory",
    ] {
        let tool = json!({ "name": name, "args": { "book_id": "b", "id": "x" } });
        let line = json!({ "call": { "id": 1, "tool": tool } }).to_string();
        let decoded = decode::<ToApp>(line.as_bytes());
        assert_eq!(decoded, Err(ProtocolError::Malformed), "{line}");
    }
}

// --- T37: the last session ---

#[test]
fn the_last_session_has_a_stable_wire_format() {
    for cursor in [json!(null), json!("00000000000000ff-20000")] {
        let tool = json!({ "name": "read_last_session", "args": { "cursor": cursor } });
        let line = json!({ "call": { "id": 1, "tool": tool } });
        let call = decode::<ToApp>(line.to_string().as_bytes());
        let call = call.unwrap_or_else(|error| panic!("{error}: {tool}"));
        assert_eq!(serde_json::to_value(&call).unwrap(), line);
    }
}

/// The book is always the open one, and the app decides which session it is.
#[test]
fn the_last_session_takes_only_where_to_go_on() {
    let good = json!({ "name": "read_last_session", "args": { "cursor": null } });
    let line = json!({ "call": { "id": 1, "tool": good } }).to_string();
    assert!(decode::<ToApp>(line.as_bytes()).is_ok(), "{line}");
    for field in ["book_id", "since", "path"] {
        let mut extra = good.clone();
        extra["args"][field] = json!("x");
        let line = json!({ "call": { "id": 1, "tool": extra } }).to_string();
        let decoded = decode::<ToApp>(line.as_bytes());
        assert_eq!(decoded, Err(ProtocolError::Malformed), "{line}");
    }
}

// --- T57: the memory ---

/// The memory tools, as the sidecar sends them.
fn memory_tools() -> [serde_json::Value; 4] {
    [
        json!({ "name": "read_memory", "args": { "book_id": "b" } }),
        json!({ "name": "save_book_memory",
            "args": { "book_id": "b", "text": "x", "replaces": null } }),
        json!({ "name": "save_book_memory",
            "args": { "book_id": "b", "text": "x", "replaces": "m" } }),
        json!({ "name": "save_user_memory", "args": { "book_id": "b", "text": "x" } }),
    ]
}

#[test]
fn the_memory_tools_have_a_stable_wire_format() {
    for tool in memory_tools() {
        let line = json!({ "call": { "id": 1, "tool": tool } });
        let call = decode::<ToApp>(line.to_string().as_bytes());
        let call = call.unwrap_or_else(|error| panic!("{error}: {tool}"));
        assert_eq!(serde_json::to_value(&call).unwrap(), line);
    }
}

/// The AI cannot say that the user accepted an item, nor reach another book.
#[test]
fn a_memory_tool_takes_only_its_own_arguments() {
    for tool in memory_tools() {
        let good = json!({ "call": { "id": 1, "tool": tool } }).to_string();
        assert!(decode::<ToApp>(good.as_bytes()).is_ok(), "{good}");
        for field in ["approved", "from_book", "path"] {
            let mut extra = tool.clone();
            extra["args"][field] = json!("x");
            let line = json!({ "call": { "id": 1, "tool": extra } }).to_string();
            let decoded = decode::<ToApp>(line.as_bytes());
            assert_eq!(decoded, Err(ProtocolError::Malformed), "{line}");
        }
    }
}

// --- T40: the canvas ---

/// The canvas tools, as the sidecar sends them.
fn canvas_tools() -> [serde_json::Value; 5] {
    [
        json!({ "name": "read_canvas", "args": { "cursor": 3 } }),
        json!({ "name": "create_canvas_card",
            "args": { "book_id": "b", "text": "x", "quote": null, "chapter": null,
                "page": null, "occurrence": null, "from": null, "label": null } }),
        json!({ "name": "create_canvas_card",
            "args": { "book_id": "b", "text": "x", "quote": "y", "chapter": 1,
                "page": 2, "occurrence": 3, "from": "c", "label": "z" } }),
        json!({ "name": "link_canvas_cards",
            "args": { "book_id": "b", "from": "c", "to": "d", "label": null } }),
        json!({ "name": "arrange_canvas", "args": { "book_id": "b" } }),
    ]
}

#[test]
fn the_canvas_tools_have_a_stable_wire_format() {
    for tool in canvas_tools() {
        let line = json!({ "call": { "id": 1, "tool": tool } });
        let call = decode::<ToApp>(line.to_string().as_bytes());
        let call = call.unwrap_or_else(|error| panic!("{error}: {tool}"));
        assert_eq!(serde_json::to_value(&call).unwrap(), line);
    }
}

/// The AI says neither where a card goes nor who made it, and it brings no picture.
#[test]
fn a_canvas_tool_takes_only_its_own_arguments() {
    let good = json!({ "call": { "id": 1, "tool": canvas_tools()[0] } }).to_string();
    assert!(decode::<ToApp>(good.as_bytes()).is_ok(), "{good}");
    for tool in canvas_tools() {
        for field in ["x", "place", "source", "image", "color", "path"] {
            let mut extra = tool.clone();
            extra["args"][field] = json!("x");
            let line = json!({ "call": { "id": 1, "tool": extra } }).to_string();
            let decoded = decode::<ToApp>(line.as_bytes());
            assert_eq!(decoded, Err(ProtocolError::Malformed), "{line}");
        }
    }
}

#[test]
fn there_is_no_message_to_change_or_delete_a_card() {
    for name in [
        "delete_canvas_card",
        "edit_canvas_card",
        "move_canvas_card",
        "unlink_canvas_cards",
        "clear_canvas",
    ] {
        let tool = json!({ "name": name, "args": { "book_id": "b", "id": "x" } });
        let line = json!({ "call": { "id": 1, "tool": tool } }).to_string();
        let decoded = decode::<ToApp>(line.as_bytes());
        assert_eq!(decoded, Err(ProtocolError::Malformed), "{line}");
    }
}
