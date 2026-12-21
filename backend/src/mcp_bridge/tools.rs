//! What each tool reads. Only ReadYomu data, through the same rules as the window.

use readyomu_protocol::Tool;
use serde_json::Value;

use crate::current_book::CurrentBook;
use crate::store::Store;

pub fn answer(store: &Store, current: &CurrentBook, tool: Tool) -> Result<Value, &'static str> {
    let _ = (store, current, tool);
    Err("not_implemented")
}
