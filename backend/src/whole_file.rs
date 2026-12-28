//! Files the user must never find half written.

use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::Path,
};

use crate::store::new_id;

/// The whole file or nothing: written aside, in the same folder, then put in place.
pub fn write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let part = path.with_file_name(format!(".readyomu-{}.tmp", new_id()));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&part)?;
    let written = file.write_all(bytes).and_then(|()| file.sync_all());
    drop(file);
    let placed = written.and_then(|()| fs::rename(&part, path));
    if placed.is_err() {
        // Only the file made above.
        let _ = fs::remove_file(&part);
    }
    placed
}
