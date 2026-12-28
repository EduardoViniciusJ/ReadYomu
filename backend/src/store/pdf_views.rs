use readyomu_domain::PdfView;
use rusqlite::{OptionalExtension, Row, params};

use super::{Library, StoreError, now, read_json, to_json};

impl Library {
    /// `None` if the pages of the book were never arranged.
    pub fn pdf_view(&self, book_id: &str) -> Result<Option<PdfView>, StoreError> {
        let sql = "SELECT * FROM pdf_views WHERE book_id = ?1";
        Ok(self.conn().query_row(sql, [book_id], read).optional()?)
    }

    /// Replaces the whole arrangement.
    pub fn set_pdf_view(&self, book_id: &str, view: &PdfView) -> Result<(), StoreError> {
        self.conn().execute(
            "INSERT INTO pdf_views (book_id, crop_margins, split_pages, turn, page_turns,
                content, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
             ON CONFLICT (book_id) DO UPDATE SET crop_margins = ?2, split_pages = ?3,
                turn = ?4, page_turns = ?5, content = ?6, updated_at = ?7",
            params![
                book_id,
                view.crop_margins,
                view.split_pages,
                view.turn,
                to_json(&view.page_turns)?,
                view.content.as_ref().map(to_json).transpose()?,
                now(),
            ],
        )?;
        Ok(())
    }
}

fn read(row: &Row) -> rusqlite::Result<PdfView> {
    let is_measured = row.get::<_, Option<String>>("content")?.is_some();
    Ok(PdfView {
        crop_margins: row.get("crop_margins")?,
        split_pages: row.get("split_pages")?,
        turn: row.get("turn")?,
        page_turns: read_json(row, "page_turns")?,
        content: is_measured.then(|| read_json(row, "content")).transpose()?,
    })
}
