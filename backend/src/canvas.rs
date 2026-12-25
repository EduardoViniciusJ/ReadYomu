//! The canvas of a book, as the interface sends and shows it.

use serde::{Deserialize, Serialize};

use crate::store::Store;

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

/// A card or a group. The place is on the board, not inside the group.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeData {
    id: String,
    kind: String,
    highlight_id: Option<String>,
    note_id: Option<String>,
    group_id: Option<String>,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    body: String,
    color: Option<String>,
}

/// An arrow between two nodes.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeData {
    id: String,
    from_id: String,
    to_id: String,
    label: String,
}

#[derive(Debug, Serialize)]
pub struct CanvasView {
    nodes: Vec<NodeData>,
    edges: Vec<EdgeData>,
}

/// What to write and what to delete. The nodes and arrows left out stay as they are.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasChangesInput {
    nodes: Vec<NodeData>,
    edges: Vec<EdgeData>,
    removed_nodes: Vec<String>,
    removed_edges: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasSummary {
    book_id: String,
    /// Without the groups.
    cards: u32,
    updated_at: i64,
}

pub fn list(_store: &Store) -> Result<Vec<CanvasSummary>> {
    Ok(Vec::new())
}

pub fn get(_store: &Store, _book_id: &str) -> Result<CanvasView> {
    Ok(CanvasView {
        nodes: Vec::new(),
        edges: Vec::new(),
    })
}

pub fn save(_store: &Store, _book_id: &str, _changes: CanvasChangesInput) -> Result<()> {
    Ok(())
}
