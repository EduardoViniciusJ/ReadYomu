use readyomu_domain::{Color, StrokeShape, StrokeTool, check_drawing_size};
use rusqlite::{Error as SqlError, Row, Transaction, params};

use super::{Library, StoreError, found, now, read_json, read_tag, to_json};

/// A freehand stroke on the board.
#[derive(Debug, Clone, PartialEq)]
pub struct CanvasStroke {
    pub id: String,
    pub tool: StrokeTool,
    pub color: Option<Color>,
    pub shape: StrokeShape,
    pub drawn_at: i64,
}

impl Library {
    /// In the order they were drawn.
    pub fn canvas_strokes(&self, book_id: &str) -> Result<Vec<CanvasStroke>, StoreError> {
        let conn = self.conn();
        let sql = "SELECT * FROM canvas_strokes WHERE book_id = ?1 ORDER BY drawn_at, rowid";
        let mut statement = conn.prepare(sql)?;
        let strokes = statement.query_map([book_id], read_stroke)?;
        Ok(strokes.collect::<Result<_, _>>()?)
    }
}

pub(super) fn write_strokes(
    tx: &Transaction,
    book_id: &str,
    strokes: &[CanvasStroke],
) -> Result<(), StoreError> {
    // No row changes when the id is of another book.
    let mut statement = tx.prepare(
        "INSERT INTO canvas_strokes (id, book_id, tool, color, size, points, pressures,
            point_count, drawn_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
         ON CONFLICT (id) DO UPDATE SET tool = excluded.tool, color = excluded.color,
            size = excluded.size, points = excluded.points, pressures = excluded.pressures,
            point_count = excluded.point_count, drawn_at = excluded.drawn_at,
            updated_at = excluded.updated_at
         WHERE canvas_strokes.book_id = excluded.book_id",
    )?;
    for stroke in strokes {
        let shape = &stroke.shape;
        found(statement.execute(params![
            stroke.id,
            book_id,
            stroke.tool.tag(),
            stroke.color.map(|color| color.to_string()),
            shape.size(),
            to_json(&shape.points())?,
            shape.pressures().map(|all| to_json(&all)).transpose()?,
            shape.len() as i64,
            stroke.drawn_at,
            now(),
        ])?)?;
    }
    Ok(())
}

pub(super) fn check_drawing(tx: &Transaction, book_id: &str) -> Result<(), StoreError> {
    let sql = "SELECT COUNT(*), COALESCE(SUM(point_count), 0) FROM canvas_strokes
         WHERE book_id = ?1";
    let (strokes, points): (u32, u32) =
        tx.query_row(sql, [book_id], |row| Ok((row.get(0)?, row.get(1)?)))?;
    check_drawing_size(strokes as usize, points as usize).map_err(|_| StoreError::CanvasFull)
}

pub(super) fn read_stroke(row: &Row) -> rusqlite::Result<CanvasStroke> {
    let color: Option<String> = row.get("color")?;
    let pressures: Option<String> = row.get("pressures")?;
    let pressures = match pressures {
        None => None,
        Some(_) => Some(read_json(row, "pressures")?),
    };
    let shape = StrokeShape::new(row.get("size")?, read_json(row, "points")?, pressures);
    Ok(CanvasStroke {
        id: row.get("id")?,
        tool: read_tag(row, "tool", StrokeTool::from_tag)?,
        color: match color {
            None => None,
            Some(_) => Some(read_tag(row, "color", Color::from_hex)?),
        },
        shape: shape.map_err(|error| SqlError::ToSqlConversionFailure(error.code().into()))?,
        drawn_at: row.get("drawn_at")?,
    })
}
