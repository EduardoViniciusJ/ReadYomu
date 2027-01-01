//! Reading the scanned pages of the library in the background, one at a time.

mod language;
mod queue;
mod reader;
mod service;
mod status;

pub use language::Chosen;
pub use reader::{BookReader, Count, Ended};
pub use service::{Ocr, PROGRESS_EVENT};
pub use status::{OcrState, OcrStatus};
