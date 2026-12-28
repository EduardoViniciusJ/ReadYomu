//! Reads base64, the only text the window sends bytes in (`rawBytes` in bridge.ts).

/// How many bytes a text of this length gives. Nothing is read, so it is known before any copy.
pub fn decoded_len(text: &str) -> usize {
    let padding = text.bytes().rev().take(2).filter(|byte| *byte == b'=');
    (text.len() / 4 * 3).saturating_sub(padding.count())
}

/// `None` for anything `btoa` does not write.
pub fn decode(text: &str) -> Option<Vec<u8>> {
    let (groups, rest) = text.as_bytes().as_chunks::<4>();
    if !rest.is_empty() {
        return None;
    }
    let mut bytes = Vec::with_capacity(groups.len() * 3);
    for (at, group) in groups.iter().enumerate() {
        let letters = match group {
            [_, _, b'=', b'='] => 2,
            [_, _, _, b'='] => 3,
            _ => 4,
        };
        // Only the end of the text may be shorter.
        if letters < 4 && at + 1 < groups.len() {
            return None;
        }
        let mut bits = 0;
        for letter in &group[..letters] {
            bits = bits << 6 | value(*letter)?;
        }
        bits <<= 6 * (4 - letters);
        bytes.extend_from_slice(&bits.to_be_bytes()[1..letters]);
    }
    Some(bytes)
}

fn value(letter: u8) -> Option<u32> {
    let value = match letter {
        b'A'..=b'Z' => letter - b'A',
        b'a'..=b'z' => letter - b'a' + 26,
        b'0'..=b'9' => letter - b'0' + 52,
        b'+' => 62,
        b'/' => 63,
        _ => return None,
    };
    Some(value.into())
}
