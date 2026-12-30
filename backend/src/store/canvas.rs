use std::collections::HashSet;

use readyomu_domain::{
    CanvasColor, CanvasNodeKind, CanvasRect, CanvasShape, Color, NoteSource, check_canvas_size,
};
use rusqlite::{Connection, OptionalExtension, Row, Transaction, params};

use super::canvas_strokes::{CanvasStroke, check_drawing, write_strokes};
use super::notes::{NotePoint, read_point};
use super::{Library, StoreError, found, now, read_tag, to_json};

/// A card or a group on the board.
#[derive(Debug, Clone, PartialEq)]
pub struct CanvasNode {
    pub id: String,
    pub kind: CanvasNodeKind,
    pub highlight_id: Option<String>,
    pub note_id: Option<String>,
    pub group_id: Option<String>,
    pub rect: CanvasRect,
    pub body: String,
    pub color: Option<CanvasColor>,
    pub image_id: Option<String>,
    /// Of a page of the book, or of the passage a text comes from.
    pub place: Option<NotePoint>,
    pub shape: Option<CanvasShape>,
    /// Who made it. Only a new card takes it: saving one again does not change it.
    pub source: NoteSource,
    /// Where the AI last put it, if it did.
    pub ai_place: Option<CanvasRect>,
}

impl CanvasNode {
    /// Made by the AI, still where it was put, and in no group: the AI may move it.
    pub(super) fn is_placed_by_ai(&self) -> bool {
        let there = self.ai_place == Some(self.rect);
        self.source == NoteSource::Ai && self.group_id.is_none() && there
    }
}

/// An arrow between two nodes.
#[derive(Debug, Clone, PartialEq)]
pub struct CanvasEdge {
    pub id: String,
    pub from_id: String,
    pub to_id: String,
    pub label: String,
}

/// What to write and what to delete.
#[derive(Debug, Default)]
pub struct CanvasChanges {
    pub nodes: Vec<CanvasNode>,
    /// The ids of those that keep the place, the size and the group they have here: who
    /// changed them may not know of the last ones.
    pub unmoved_nodes: Vec<String>,
    pub edges: Vec<CanvasEdge>,
    pub removed_nodes: Vec<String>,
    pub removed_edges: Vec<String>,
    pub strokes: Vec<CanvasStroke>,
    pub removed_strokes: Vec<String>,
    /// `Some(None)`: the one of the theme again.
    pub background: Option<Option<Color>>,
}

/// A book that has something on its canvas.
#[derive(Debug)]
pub struct CanvasCount {
    pub book_id: String,
    /// Without the groups.
    pub cards: u32,
    pub updated_at: i64,
}

impl Library {
    /// The books in the library with a canvas, the last changed first.
    pub fn canvases(&self) -> Result<Vec<CanvasCount>, StoreError> {
        let conn = self.conn();
        let mut statement = conn.prepare(
            "SELECT book_id, SUM(card) AS cards, MAX(i.updated_at) AS changed
             FROM (SELECT book_id, kind <> 'group' AS card, updated_at FROM canvas_nodes
                UNION ALL SELECT book_id, 0, updated_at FROM canvas_strokes) i
             JOIN books b ON b.id = i.book_id
             WHERE b.removed_at IS NULL GROUP BY book_id ORDER BY changed DESC, book_id",
        )?;
        let counts = statement.query_map([], |row| {
            Ok(CanvasCount {
                book_id: row.get("book_id")?,
                cards: row.get("cards")?,
                updated_at: row.get("changed")?,
            })
        })?;
        Ok(counts.collect::<Result<_, _>>()?)
    }

    /// In the order they were created: a newer card is drawn over an older one.
    pub fn canvas_nodes(&self, book_id: &str) -> Result<Vec<CanvasNode>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT * FROM canvas_nodes WHERE book_id = ?1 ORDER BY created_at, rowid";
        let mut statement = conn.prepare(sql)?;
        let nodes = statement.query_map([book_id], read_node)?;
        Ok(nodes.collect::<Result<_, _>>()?)
    }

    pub fn canvas_edges(&self, book_id: &str) -> Result<Vec<CanvasEdge>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT * FROM canvas_edges WHERE book_id = ?1 ORDER BY created_at, rowid";
        let mut statement = conn.prepare(sql)?;
        let edges = statement.query_map([book_id], read_edge)?;
        Ok(edges.collect::<Result<_, _>>()?)
    }

    /// `None`: the one of the theme.
    pub fn canvas_background(&self, book_id: &str) -> Result<Option<Color>, StoreError> {
        let sql = "SELECT color FROM canvas_backgrounds WHERE book_id = ?1";
        let read = |row: &Row| read_tag(row, "color", Color::from_hex);
        Ok(self.conn().query_row(sql, [book_id], read).optional()?)
    }

    /// All the changes, or none.
    pub fn save_canvas(&self, book_id: &str, changes: &CanvasChanges) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        // A card may come before its group; the references are checked at the end.
        tx.execute_batch("PRAGMA defer_foreign_keys = ON;")?;
        delete(&tx, "canvas_edges", book_id, &changes.removed_edges)?;
        delete(&tx, "canvas_nodes", book_id, &changes.removed_nodes)?;
        write_nodes(&tx, book_id, &changes.nodes, &changes.unmoved_nodes)?;
        write_edges(&tx, book_id, &changes.edges)?;
        delete(&tx, "canvas_strokes", book_id, &changes.removed_strokes)?;
        write_strokes(&tx, book_id, &changes.strokes)?;
        if let Some(color) = changes.background {
            write_background(&tx, book_id, color)?;
        }
        check_references(&tx, book_id)?;
        check_size(&tx, book_id)?;
        check_drawing(&tx, book_id)?;
        Ok(tx.commit()?)
    }
}

/// The cards of a highlight about to be deleted keep what they show, as text.
pub(super) fn keep_highlight_as_text(conn: &Connection, id: &str) -> Result<(), StoreError> {
    conn.execute(
        "UPDATE canvas_nodes SET kind = 'text', highlight_id = NULL, updated_at = ?2,
            body = h.quote || CASE WHEN h.note IS NULL THEN '' ELSE char(10, 10) || h.note END,
            color = COALESCE(canvas_nodes.color, h.color)
         FROM highlights h WHERE h.id = ?1 AND canvas_nodes.highlight_id = h.id",
        params![id, now()],
    )?;
    Ok(())
}

/// The same for a note.
pub(super) fn keep_note_as_text(conn: &Connection, id: &str) -> Result<(), StoreError> {
    conn.execute(
        "UPDATE canvas_nodes SET kind = 'text', note_id = NULL, updated_at = ?2, body = n.body
         FROM notes n WHERE n.id = ?1 AND canvas_nodes.note_id = n.id",
        params![id, now()],
    )?;
    Ok(())
}

/// What is already gone is fine: a deleted card takes its arrows along.
fn delete(tx: &Transaction, table: &str, book_id: &str, ids: &[String]) -> Result<(), StoreError> {
    let sql = format!("DELETE FROM {table} WHERE id = ?1 AND book_id = ?2");
    let mut statement = tx.prepare(&sql)?;
    for id in ids {
        statement.execute([id.as_str(), book_id])?;
    }
    Ok(())
}

/// The ones in `unmoved` keep the place they have, unless they are new.
pub(super) fn write_nodes(
    tx: &Transaction,
    book_id: &str,
    nodes: &[CanvasNode],
    unmoved: &[String],
) -> Result<(), StoreError> {
    // No row changes when the id is of another book.
    let mut statement = tx.prepare(
        "INSERT INTO canvas_nodes (id, book_id, kind, highlight_id, note_id, group_id,
            x, y, w, h, body, color, image_id, segment, offset, anchor, shape,
            created_at, updated_at, source, ai_place)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17,
            ?18, ?18, ?19, ?20)
         ON CONFLICT (id) DO UPDATE SET kind = excluded.kind,
            highlight_id = excluded.highlight_id, note_id = excluded.note_id,
            group_id = iif(?21, group_id, excluded.group_id), x = iif(?21, x, excluded.x),
            y = iif(?21, y, excluded.y), w = iif(?21, w, excluded.w),
            h = iif(?21, h, excluded.h),
            ai_place = iif(?21, ai_place, COALESCE(excluded.ai_place, ai_place)),
            body = excluded.body, color = excluded.color,
            image_id = excluded.image_id, segment = excluded.segment,
            offset = excluded.offset, anchor = excluded.anchor, shape = excluded.shape,
            updated_at = excluded.updated_at
         WHERE canvas_nodes.book_id = excluded.book_id",
    )?;
    let unmoved: HashSet<_> = unmoved.iter().collect();
    for node in nodes {
        let place = node.place.as_ref();
        let ai_place = node.ai_place.map(|rect| [rect.x, rect.y, rect.w, rect.h]);
        found(statement.execute(params![
            node.id,
            book_id,
            node.kind.tag(),
            node.highlight_id,
            node.note_id,
            node.group_id,
            node.rect.x,
            node.rect.y,
            node.rect.w,
            node.rect.h,
            node.body,
            node.color.map(|color| color.to_string()),
            node.image_id,
            place.map(|place| place.location.segment),
            place.map(|place| place.location.offset),
            place.map(|place| to_json(&place.anchor)).transpose()?,
            node.shape.map(CanvasShape::tag),
            now(),
            node.source.tag(),
            ai_place.as_ref().map(to_json).transpose()?,
            unmoved.contains(&node.id),
        ])?)?;
    }
    Ok(())
}

pub(super) fn write_edges(
    tx: &Transaction,
    book_id: &str,
    edges: &[CanvasEdge],
) -> Result<(), StoreError> {
    let mut statement = tx.prepare(
        "INSERT INTO canvas_edges (id, book_id, from_id, to_id, label, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         ON CONFLICT (id) DO UPDATE SET from_id = excluded.from_id, to_id = excluded.to_id,
            label = excluded.label, updated_at = excluded.updated_at
         WHERE canvas_edges.book_id = excluded.book_id",
    )?;
    for edge in edges {
        found(statement.execute(params![
            edge.id,
            book_id,
            edge.from_id,
            edge.to_id,
            edge.label,
            now(),
        ])?)?;
    }
    Ok(())
}

fn write_background(
    tx: &Transaction,
    book_id: &str,
    color: Option<Color>,
) -> Result<(), StoreError> {
    let Some(color) = color else {
        let sql = "DELETE FROM canvas_backgrounds WHERE book_id = ?1";
        tx.execute(sql, [book_id])?;
        return Ok(());
    };
    tx.execute(
        "INSERT INTO canvas_backgrounds (book_id, color) VALUES (?1, ?2)
         ON CONFLICT (book_id) DO UPDATE SET color = excluded.color",
        params![book_id, color.to_string()],
    )?;
    Ok(())
}

/// Everything a node or an arrow points to is in the same book, and only a group
/// holds cards.
fn check_references(tx: &Transaction, book_id: &str) -> Result<(), StoreError> {
    let missing = "SELECT 1 FROM canvas_nodes n
         LEFT JOIN highlights h ON h.id = n.highlight_id AND h.book_id = n.book_id
         LEFT JOIN notes t ON t.id = n.note_id AND t.book_id = n.book_id
         LEFT JOIN canvas_images i ON i.id = n.image_id AND i.book_id = n.book_id
         LEFT JOIN canvas_nodes g ON g.id = n.group_id AND g.book_id = n.book_id
         WHERE n.book_id = ?1 AND ((n.highlight_id IS NOT NULL AND h.id IS NULL)
            OR (n.note_id IS NOT NULL AND t.id IS NULL)
            OR (n.image_id IS NOT NULL AND i.id IS NULL)
            OR (n.group_id IS NOT NULL AND g.id IS NULL))
         UNION ALL
         SELECT 1 FROM canvas_edges e
         LEFT JOIN canvas_nodes a ON a.id = e.from_id AND a.book_id = e.book_id
         LEFT JOIN canvas_nodes b ON b.id = e.to_id AND b.book_id = e.book_id
         WHERE e.book_id = ?1 AND (a.id IS NULL OR b.id IS NULL)";
    if tx.prepare(missing)?.exists([book_id])? {
        return Err(StoreError::NotFound);
    }
    let misplaced = "SELECT 1 FROM canvas_nodes n JOIN canvas_nodes g ON g.id = n.group_id
         WHERE n.book_id = ?1 AND (g.kind <> 'group' OR n.kind = 'group')";
    if tx.prepare(misplaced)?.exists([book_id])? {
        return Err(StoreError::InvalidValue);
    }
    Ok(())
}

pub(super) fn check_size(tx: &Transaction, book_id: &str) -> Result<(), StoreError> {
    let sql = "SELECT (SELECT COUNT(*) FROM canvas_nodes WHERE book_id = ?1),
            (SELECT COUNT(*) FROM canvas_edges WHERE book_id = ?1)";
    let (nodes, edges): (u32, u32) =
        tx.query_row(sql, [book_id], |row| Ok((row.get(0)?, row.get(1)?)))?;
    check_canvas_size(nodes as usize, edges as usize).map_err(|_| StoreError::CanvasFull)
}

pub(super) fn read_node(row: &Row) -> rusqlite::Result<CanvasNode> {
    let color: Option<String> = row.get("color")?;
    let shape: Option<String> = row.get("shape")?;
    Ok(CanvasNode {
        id: row.get("id")?,
        kind: read_tag(row, "kind", CanvasNodeKind::from_tag)?,
        highlight_id: row.get("highlight_id")?,
        note_id: row.get("note_id")?,
        group_id: row.get("group_id")?,
        rect: CanvasRect {
            x: row.get("x")?,
            y: row.get("y")?,
            w: row.get("w")?,
            h: row.get("h")?,
        },
        body: row.get("body")?,
        color: match color {
            None => None,
            Some(_) => Some(read_tag(row, "color", CanvasColor::from_tag)?),
        },
        image_id: row.get("image_id")?,
        place: read_point(row)?,
        shape: match shape {
            None => None,
            Some(_) => Some(read_tag(row, "shape", CanvasShape::from_tag)?),
        },
        source: read_tag(row, "source", NoteSource::from_tag)?,
        ai_place: read_ai_place(row)?,
    })
}

fn read_ai_place(row: &Row) -> rusqlite::Result<Option<CanvasRect>> {
    let text: Option<String> = row.get("ai_place")?;
    // One that cannot be read only makes the card of the user.
    let place = text.and_then(|text| serde_json::from_str::<[f64; 4]>(&text).ok());
    Ok(place.map(|[x, y, w, h]| CanvasRect { x, y, w, h }))
}

fn read_edge(row: &Row) -> rusqlite::Result<CanvasEdge> {
    Ok(CanvasEdge {
        id: row.get("id")?,
        from_id: row.get("from_id")?,
        to_id: row.get("to_id")?,
        label: row.get("label")?,
    })
}
