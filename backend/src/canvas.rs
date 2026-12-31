//! The canvas of a book, as the interface sends and shows it.

use readyomu_domain::{
    BookFormat, CanvasColor, CanvasNodeKind, CanvasRect, CanvasShape, Color, DomainError,
    NoteSource, StrokeShape, StrokeTool, check_canvas_changes, check_canvas_label,
    check_changed_points, check_drawn_at,
};
use serde::{Deserialize, Deserializer, Serialize};

use crate::annotations::{NotePlace, point};
use crate::library::{check_id, find};
use crate::places::Places;
use crate::store::{
    Book, CanvasChanges, CanvasCount, CanvasEdge, CanvasNode, CanvasStroke, NotePoint, Store,
    StoreError,
};

/// Every failure is the stable code the interface translates.
type Result<T> = std::result::Result<T, &'static str>;

const INVALID: &str = DomainError::InvalidValue.code();
const INVALID_COLOR: &str = DomainError::InvalidColor.code();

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
    /// Of a picture, and of a page of a PDF.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    image_id: Option<String>,
    /// Of a page, or of the passage a text comes from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    place: Option<PageData>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    shape: Option<String>,
    /// Who made it; missing: the user. What the window sends counts only for a card that
    /// is not there, such as one it brings back.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    source: Option<String>,
    /// Where the AI last put it. The window sends it back as it got it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ai_place: Option<RectData>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
struct RectData {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

impl RectData {
    fn check(self) -> Result<CanvasRect> {
        let Self { x, y, w, h } = self;
        let rect = CanvasRect { x, y, w, h };
        rect.check().map_err(DomainError::code)?;
        Ok(rect)
    }
}

/// Where a page or a passage is in the book. Its names only come from here: what the window sends of
/// them is ignored.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PageData {
    #[serde(flatten)]
    at: NotePlace,
    #[serde(skip_deserializing)]
    chapter: Option<String>,
    #[serde(skip_deserializing)]
    page: Option<u32>,
    #[serde(skip_deserializing, skip_serializing_if = "Option::is_none")]
    publisher_page: Option<String>,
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

/// A freehand stroke. `points` are x, y, x, y… on the board.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StrokeData {
    id: String,
    tool: String,
    color: Option<String>,
    size: f64,
    points: Vec<f64>,
    pressures: Option<Vec<f64>>,
    drawn_at: i64,
}

#[derive(Debug, Serialize)]
pub struct CanvasView {
    nodes: Vec<NodeData>,
    edges: Vec<EdgeData>,
    /// Missing: none.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    strokes: Vec<StrokeData>,
    /// Missing: the one of the theme.
    #[serde(skip_serializing_if = "Option::is_none")]
    background: Option<Color>,
}

/// What to write and what to delete. The nodes and arrows left out stay as they are.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasChangesInput {
    nodes: Vec<NodeData>,
    edges: Vec<EdgeData>,
    removed_nodes: Vec<String>,
    removed_edges: Vec<String>,
    /// Of `nodes`, the ones that keep the place, the size and the group they have.
    #[serde(default)]
    unmoved_nodes: Vec<String>,
    #[serde(default)]
    strokes: Vec<StrokeData>,
    #[serde(default)]
    removed_strokes: Vec<String>,
    /// Missing: as it is. Null: the one of the theme.
    #[serde(default, deserialize_with = "present")]
    background: Option<Option<String>>,
}

/// Tells a null from a field that is not there.
fn present<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<Option<Option<String>>, D::Error> {
    Option::deserialize(deserializer).map(Some)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasSummary {
    book_id: String,
    /// Without the groups.
    cards: u32,
    updated_at: i64,
}

/// The books with a canvas, the last changed first.
pub fn list(store: &Store) -> Result<Vec<CanvasSummary>> {
    let counts = store.library.canvases().map_err(code)?;
    Ok(counts.into_iter().map(CanvasSummary::from).collect())
}

pub fn get(store: &Store, book_id: &str) -> Result<CanvasView> {
    let book = find(store, book_id)?;
    let nodes = store.library.canvas_nodes(&book.id).map_err(code)?;
    let edges = store.library.canvas_edges(&book.id).map_err(code)?;
    let strokes = store.library.canvas_strokes(&book.id).map_err(code)?;
    let background = store.library.canvas_background(&book.id).map_err(code)?;
    // Only a page and a passage need them.
    let named = nodes.iter().any(|node| node.place.is_some());
    let places = named.then(|| Places::of(store, &book)).transpose();
    let places = places.map_err(code)?;
    let nodes = nodes.into_iter();
    Ok(CanvasView {
        nodes: nodes.map(|node| shown(node, places.as_ref())).collect(),
        edges: edges.into_iter().map(EdgeData::from).collect(),
        strokes: strokes.into_iter().map(StrokeData::from).collect(),
        background,
    })
}

pub fn save(store: &Store, book_id: &str, changes: CanvasChangesInput) -> Result<()> {
    let book = find(store, book_id)?;
    // Before reading the lists.
    check_size(&changes).map_err(DomainError::code)?;
    check_ids(&changes.removed_nodes)?;
    check_ids(&changes.removed_edges)?;
    check_ids(&changes.unmoved_nodes)?;
    check_ids(&changes.removed_strokes)?;
    let nodes = changes.nodes.into_iter().map(|data| node(data, &book));
    let edges = changes.edges.into_iter().map(edge);
    let strokes = changes.strokes.into_iter().map(stroke);
    let changes = CanvasChanges {
        nodes: nodes.collect::<Result<_>>()?,
        unmoved_nodes: changes.unmoved_nodes,
        edges: edges.collect::<Result<_>>()?,
        removed_nodes: changes.removed_nodes,
        removed_edges: changes.removed_edges,
        strokes: strokes.collect::<Result<_>>()?,
        removed_strokes: changes.removed_strokes,
        background: changes.background.map(parse_hex).transpose()?,
    };
    store.library.save_canvas(&book.id, &changes).map_err(code)
}

fn code(error: StoreError) -> &'static str {
    error.code()
}

/// The board has no limit, but one save does.
fn check_size(changes: &CanvasChangesInput) -> std::result::Result<(), DomainError> {
    let counts = [
        changes.nodes.len(),
        changes.edges.len(),
        changes.strokes.len(),
        changes.removed_nodes.len(),
        changes.removed_edges.len(),
        changes.removed_strokes.len(),
        changes.unmoved_nodes.len(),
    ];
    counts.into_iter().try_for_each(check_canvas_changes)?;
    let points = changes.strokes.iter().map(|stroke| stroke.points.len() / 2);
    check_changed_points(points.sum())
}

/// The ids of a canvas, and the ones they point to.
fn check_ids<'a>(ids: impl IntoIterator<Item = &'a String>) -> Result<()> {
    let mut ids = ids.into_iter();
    ids.try_for_each(|id| check_id(id).map_err(|_| INVALID))
}

fn node(data: NodeData, book: &Book) -> Result<CanvasNode> {
    let points_to = [
        &data.highlight_id,
        &data.note_id,
        &data.group_id,
        &data.image_id,
    ];
    check_ids(points_to.into_iter().flatten().chain([&data.id]))?;
    let kind = CanvasNodeKind::from_tag(&data.kind).ok_or(INVALID)?;
    let color = data.color.as_deref().map(parse_color).transpose()?;
    let (x, y, w, h) = (data.x, data.y, data.w, data.h);
    let rect = RectData { x, y, w, h }.check()?;
    if !has_only_what_it_shows(kind, &data, book.format) {
        return Err(INVALID);
    }
    let shape = data.shape.as_deref();
    let shape = shape.map(|tag| CanvasShape::from_tag(tag).ok_or(INVALID));
    let source = data.source.as_deref();
    let source = source.map(|tag| NoteSource::from_tag(tag).ok_or(INVALID));
    kind.check_body(&data.body).map_err(DomainError::code)?;
    Ok(CanvasNode {
        id: data.id,
        kind,
        highlight_id: data.highlight_id,
        note_id: data.note_id,
        group_id: data.group_id,
        rect,
        body: data.body,
        color,
        image_id: data.image_id,
        place: data.place.map(|place| point(place.at, book)).transpose()?,
        shape: shape.transpose()?,
        source: source.transpose()?.unwrap_or(NoteSource::User),
        ai_place: data.ai_place.map(RectData::check).transpose()?,
    })
}

/// Each kind points only to what it shows, and a group is in no group. A page of a PDF is
/// a photo; of the others, a text. A text may say where in the book it comes from.
fn has_only_what_it_shows(kind: CanvasNodeKind, data: &NodeData, format: BookFormat) -> bool {
    let page = kind == CanvasNodeKind::Page;
    let photo = page && format == BookFormat::Pdf;
    let nested = kind == CanvasNodeKind::Group && data.group_id.is_some();
    data.highlight_id.is_some() == (kind == CanvasNodeKind::Highlight)
        && data.note_id.is_some() == (kind == CanvasNodeKind::Note)
        && data.image_id.is_some() == (photo || kind == CanvasNodeKind::Image)
        && (data.place.is_some() == page || kind == CanvasNodeKind::Text)
        && data.shape.is_some() == (kind == CanvasNodeKind::Shape)
        && !(photo && !data.body.is_empty())
        && !nested
}

fn edge(data: EdgeData) -> Result<CanvasEdge> {
    check_ids([&data.id, &data.from_id, &data.to_id])?;
    if data.from_id == data.to_id {
        return Err(INVALID);
    }
    check_canvas_label(&data.label).map_err(DomainError::code)?;
    Ok(CanvasEdge {
        id: data.id,
        from_id: data.from_id,
        to_id: data.to_id,
        label: data.label,
    })
}

fn stroke(data: StrokeData) -> Result<CanvasStroke> {
    check_ids([&data.id])?;
    let tool = StrokeTool::from_tag(&data.tool).ok_or(INVALID)?;
    let color = parse_hex(data.color)?;
    tool.check_color(color).map_err(DomainError::code)?;
    check_drawn_at(data.drawn_at).map_err(DomainError::code)?;
    let shape = StrokeShape::new(data.size, data.points, data.pressures);
    Ok(CanvasStroke {
        id: data.id,
        tool,
        color,
        shape: shape.map_err(DomainError::code)?,
        drawn_at: data.drawn_at,
    })
}

fn parse_color(color: &str) -> Result<CanvasColor> {
    CanvasColor::from_tag(color).ok_or(INVALID_COLOR)
}

fn parse_hex(color: Option<String>) -> Result<Option<Color>> {
    let parse = |hex: String| Color::from_hex(&hex).ok_or(INVALID_COLOR);
    color.map(parse).transpose()
}

fn shown(node: CanvasNode, places: Option<&Places>) -> NodeData {
    NodeData {
        id: node.id,
        kind: node.kind.tag().into(),
        highlight_id: node.highlight_id,
        note_id: node.note_id,
        group_id: node.group_id,
        x: node.rect.x,
        y: node.rect.y,
        w: node.rect.w,
        h: node.rect.h,
        body: node.body,
        color: node.color.map(|color| color.to_string()),
        image_id: node.image_id,
        place: node.place.map(|place| page_data(place, places)),
        shape: node.shape.map(|shape| shape.tag().into()),
        source: (node.source == NoteSource::Ai).then(|| node.source.tag().into()),
        ai_place: node.ai_place.map(|rect| RectData {
            x: rect.x,
            y: rect.y,
            w: rect.w,
            h: rect.h,
        }),
    }
}

fn page_data(point: NotePoint, places: Option<&Places>) -> PageData {
    let at = point.location;
    let place = places.map(|places| places.at(at)).unwrap_or_default();
    PageData {
        at: NotePlace {
            segment: at.segment.into(),
            offset: at.offset.into(),
            anchor: serde_json::json!(point.anchor),
        },
        chapter: place.chapter,
        page: place.page,
        publisher_page: place.publisher_page,
    }
}

impl From<CanvasEdge> for EdgeData {
    fn from(edge: CanvasEdge) -> Self {
        Self {
            id: edge.id,
            from_id: edge.from_id,
            to_id: edge.to_id,
            label: edge.label,
        }
    }
}

impl From<CanvasStroke> for StrokeData {
    fn from(stroke: CanvasStroke) -> Self {
        Self {
            id: stroke.id,
            tool: stroke.tool.tag().into(),
            color: stroke.color.map(|color| color.to_string()),
            size: stroke.shape.size(),
            points: stroke.shape.points().to_vec(),
            pressures: stroke.shape.pressures().map(<[f64]>::to_vec),
            drawn_at: stroke.drawn_at,
        }
    }
}

impl From<CanvasCount> for CanvasSummary {
    fn from(count: CanvasCount) -> Self {
        Self {
            book_id: count.book_id,
            cards: count.cards,
            updated_at: count.updated_at,
        }
    }
}
