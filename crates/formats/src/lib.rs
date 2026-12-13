//! Book file readers. Each one implements `FormatReader` from the domain.

mod epub;
mod txt;

pub use epub::EpubReader;
pub use txt::{TxtReader, decode_text};

use readyomu_domain::FormatReader;

/// Every reader the app knows, in the order they are tried.
pub fn readers() -> Vec<Box<dyn FormatReader>> {
    vec![Box::new(EpubReader), Box::new(TxtReader)]
}
