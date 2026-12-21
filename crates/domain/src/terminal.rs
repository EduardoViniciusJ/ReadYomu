//! Limits of the embedded terminal. The shell is the user's own; these only keep
//! the calls from the window within sane sizes.

use crate::DomainError;

/// Most bytes one write may carry: far above a paste of a long text.
pub const MAX_TERMINAL_INPUT: usize = 64 * 1024;

const COLUMNS: std::ops::RangeInclusive<u32> = 2..=500;
const ROWS: std::ops::RangeInclusive<u32> = 1..=200;

/// Columns and rows of the terminal, within the limits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TerminalSize {
    pub cols: u16,
    pub rows: u16,
}

impl TerminalSize {
    pub fn new(cols: u32, rows: u32) -> Result<Self, DomainError> {
        if !COLUMNS.contains(&cols) || !ROWS.contains(&rows) {
            return Err(DomainError::InvalidValue);
        }
        // Within the limits, both fit in a u16.
        Ok(Self {
            cols: cols as u16,
            rows: rows as u16,
        })
    }
}

/// What the user typed or pasted, if it fits in one write.
pub fn terminal_input(data: &str) -> Result<&[u8], DomainError> {
    if data.is_empty() || data.len() > MAX_TERMINAL_INPUT {
        return Err(DomainError::InvalidValue);
    }
    Ok(data.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn size_within_the_limits() {
        for (cols, rows) in [(2, 1), (80, 24), (500, 200)] {
            assert_eq!(
                TerminalSize::new(cols, rows),
                Ok(TerminalSize {
                    cols: cols as u16,
                    rows: rows as u16
                })
            );
        }
    }

    #[test]
    fn size_out_of_the_limits() {
        for (cols, rows) in [
            (0, 24),
            (1, 24),
            (501, 24),
            (80, 0),
            (80, 201),
            (u32::MAX, 24),
        ] {
            assert_eq!(
                TerminalSize::new(cols, rows),
                Err(DomainError::InvalidValue),
                "{cols}x{rows}"
            );
        }
    }

    #[test]
    fn input_up_to_the_limit() {
        let full = "a".repeat(MAX_TERMINAL_INPUT);
        assert_eq!(
            terminal_input(&full).map(<[u8]>::len),
            Ok(MAX_TERMINAL_INPUT)
        );
        assert_eq!(terminal_input("ç\r"), Ok("ç\r".as_bytes()));
    }

    #[test]
    fn input_over_the_limit_or_empty() {
        let over = "a".repeat(MAX_TERMINAL_INPUT + 1);
        assert_eq!(terminal_input(&over), Err(DomainError::InvalidValue));
        assert_eq!(terminal_input(""), Err(DomainError::InvalidValue));
    }
}
