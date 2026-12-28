use readyomu_domain::{CanvasImage, ImageKind, check_canvas_images};
use rusqlite::{Row, params};

use super::{Library, StoreError, now, read_tag};

/// A picture of the canvas of a book. Its bytes are in a file of their own.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredImage {
    pub id: String,
    pub book_id: String,
    pub kind: ImageKind,
}

impl Library {
    pub fn add_canvas_image(
        &self,
        book_id: &str,
        id: &str,
        image: CanvasImage,
        bytes: usize,
    ) -> Result<(), StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        tx.execute(
            "INSERT INTO canvas_images (id, book_id, kind, width, height, bytes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                id,
                book_id,
                image.kind.extension(),
                image.width,
                image.height,
                bytes as i64,
                now(),
            ],
        )?;
        let sql = "SELECT COUNT(*) FROM canvas_images WHERE book_id = ?1";
        let count: u32 = tx.query_row(sql, [book_id], |row| row.get(0))?;
        check_canvas_images(count as usize).map_err(|_| StoreError::CanvasImagesFull)?;
        Ok(tx.commit()?)
    }

    pub fn canvas_image(&self, book_id: &str, id: &str) -> Result<StoredImage, StoreError> {
        let sql = "SELECT id, book_id, kind FROM canvas_images WHERE id = ?1 AND book_id = ?2";
        Ok(self.conn().query_row(sql, [id, book_id], read)?)
    }

    /// Forgets the pictures no card shows, and returns the ones left, of every book.
    pub fn used_canvas_images(&self) -> Result<Vec<StoredImage>, StoreError> {
        let conn = self.conn();
        conn.execute(
            "DELETE FROM canvas_images WHERE NOT EXISTS
                (SELECT 1 FROM canvas_nodes n WHERE n.image_id = canvas_images.id)",
            [],
        )?;
        let mut statement = conn.prepare("SELECT id, book_id, kind FROM canvas_images")?;
        let images = statement.query_map([], read)?;
        Ok(images.collect::<Result<_, _>>()?)
    }
}

fn read(row: &Row) -> rusqlite::Result<StoredImage> {
    Ok(StoredImage {
        id: row.get("id")?,
        book_id: row.get("book_id")?,
        kind: read_tag(row, "kind", ImageKind::from_extension)?,
    })
}
