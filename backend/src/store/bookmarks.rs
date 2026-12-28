use readyomu_domain::Location;
use rusqlite::{Row, params};

use super::{Library, StoreError, found, new_id, now};

#[derive(Debug, Clone)]
pub struct NewBookmark<'a> {
    pub book_id: &'a str,
    pub location: Location,
    /// PDF only: how far across the page, from 0 to 1000.
    pub x: Option<u32>,
    /// EPUB only.
    pub cfi: Option<&'a str>,
    /// Start of the marked text, to find the place again if the text changes.
    pub quote: &'a str,
    pub label: Option<&'a str>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bookmark {
    pub id: String,
    pub location: Location,
    pub x: Option<u32>,
    pub cfi: Option<String>,
    pub quote: String,
    pub label: Option<String>,
    pub created_at: i64,
}

impl Library {
    pub fn add_bookmark(&self, bookmark: &NewBookmark) -> Result<Bookmark, StoreError> {
        let id = new_id();
        let created_at = now();
        self.conn().execute(
            "INSERT INTO bookmarks (id, book_id, segment, offset, x, cfi, quote, label,
                created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
            params![
                id,
                bookmark.book_id,
                bookmark.location.segment,
                bookmark.location.offset,
                bookmark.x,
                bookmark.cfi,
                bookmark.quote,
                bookmark.label,
                created_at,
            ],
        )?;
        Ok(Bookmark {
            id,
            location: bookmark.location,
            x: bookmark.x,
            cfi: bookmark.cfi.map(Into::into),
            quote: bookmark.quote.into(),
            label: bookmark.label.map(Into::into),
            created_at,
        })
    }

    /// The bookmarks of a book, in reading order.
    pub fn bookmarks(&self, book_id: &str) -> Result<Vec<Bookmark>, StoreError> {
        let conn = self.conn();
        let mut statement = conn
            .prepare("SELECT * FROM bookmarks WHERE book_id = ?1 ORDER BY segment, offset, id")?;
        let bookmarks = statement.query_map([book_id], read)?;
        Ok(bookmarks.collect::<Result<_, _>>()?)
    }

    pub fn set_bookmark_label(&self, id: &str, label: Option<&str>) -> Result<(), StoreError> {
        found(self.conn().execute(
            "UPDATE bookmarks SET label = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, label, now()],
        )?)
    }

    /// Not found if the bookmark is of another book.
    pub fn delete_bookmark(&self, book_id: &str, id: &str) -> Result<(), StoreError> {
        let sql = "DELETE FROM bookmarks WHERE book_id = ?1 AND id = ?2";
        found(self.conn().execute(sql, [book_id, id])?)
    }
}

fn read(row: &Row) -> rusqlite::Result<Bookmark> {
    Ok(Bookmark {
        id: row.get("id")?,
        location: Location {
            segment: row.get("segment")?,
            offset: row.get("offset")?,
        },
        x: row.get("x")?,
        cfi: row.get("cfi")?,
        quote: row.get("quote")?,
        label: row.get("label")?,
        created_at: row.get("created_at")?,
    })
}
