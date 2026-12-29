//! The names the user gave to the highlight colors. They count in every book.

use std::collections::BTreeMap;

use readyomu_domain::HighlightColor;

use super::{Library, StoreError, read_tag};

/// By the tag of the color. A color without a name is not there.
pub type ColorNames = BTreeMap<&'static str, String>;

impl Library {
    pub fn color_names(&self) -> Result<ColorNames, StoreError> {
        let conn = self.conn();
        let mut statement = conn.prepare("SELECT color, name FROM highlight_color_names")?;
        let names = statement.query_map([], |row| {
            let color = read_tag(row, "color", HighlightColor::from_tag)?;
            Ok((color.tag(), row.get("name")?))
        })?;
        Ok(names.collect::<Result<_, _>>()?)
    }

    /// `None` takes the name away.
    pub fn set_color_name(
        &self,
        color: HighlightColor,
        name: Option<&str>,
    ) -> Result<(), StoreError> {
        let conn = self.conn();
        match name {
            Some(name) => conn.execute(
                "INSERT INTO highlight_color_names (color, name) VALUES (?1, ?2)
                 ON CONFLICT (color) DO UPDATE SET name = excluded.name",
                [color.tag(), name],
            )?,
            None => conn.execute(
                "DELETE FROM highlight_color_names WHERE color = ?1",
                [color.tag()],
            )?,
        };
        Ok(())
    }
}
