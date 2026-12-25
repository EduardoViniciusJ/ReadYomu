//! What the AI program reads when it starts: what ReadYomu is, its tools and the
//! language to answer in. The app writes it in the session folder of the book.

use crate::{BookFormat, UiLanguage};

/// The instructions, as every program but Claude Code reads them.
pub const GUIDE_FILE: &str = "AGENTS.md";
/// Claude Code reads this one, which only points to the other.
pub const CLAUDE_GUIDE_FILE: &str = "CLAUDE.md";
pub const CLAUDE_GUIDE: &str = "@AGENTS.md\n";

/// The text of `GUIDE_FILE`. It takes nothing from the book file (a title could
/// carry orders to the AI): only the language of the app and the format.
pub fn assistant_guide(_language: UiLanguage, _format: BookFormat) -> String {
    String::new()
}
