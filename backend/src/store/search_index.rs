use std::path::Path;

/// `search.db`: in which blocks of the books each group of three letters is. It can
/// always be built again, and the search works without it.
#[derive(Debug)]
pub struct SearchIndex;

impl SearchIndex {
    pub(super) fn open(_dir: &Path) -> Self {
        Self
    }

    /// Ids of the books in the index.
    pub fn books(&self) -> Vec<String> {
        Vec::new()
    }
}
