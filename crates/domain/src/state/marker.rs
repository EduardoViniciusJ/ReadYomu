//! The color the next highlight gets: the last one used.

use super::AppState;
use crate::{DomainError, HighlightColor};

impl AppState {
    /// The same state with the saved color.
    pub fn with_marker_color(mut self, color: HighlightColor) -> Self {
        self.marker_color = color;
        self
    }

    pub fn set_marker_color(&mut self, color: HighlightColor) -> Result<(), DomainError> {
        if color != self.marker_color {
            self.advance()?;
            self.marker_color = color;
        }
        Ok(())
    }
}
