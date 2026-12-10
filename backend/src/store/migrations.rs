//! Opens a database and brings it to the current version, kept in `user_version`.

use std::{fs, path::Path};

use rusqlite::{Connection, OpenFlags, TransactionBehavior};

use super::StoreError;

const BACKUPS_KEPT: usize = 3;

/// Opens `path` and applies the missing `migrations`; the first one takes an empty
/// database to version 1. On failure the database stays as it was.
pub fn open(path: &Path, backups: &Path, migrations: &[&str]) -> Result<Connection, StoreError> {
    if path.exists() && file_version(path)? > migrations.len() {
        return Err(StoreError::TooNew);
    }
    let mut conn = connect(path)?;
    if version(&conn)? < migrations.len() {
        update(&mut conn, path, backups, migrations).map_err(|_| StoreError::MigrationFailed)?;
    }
    enable_foreign_keys(&conn)?;
    Ok(conn)
}

/// Version of a file that must not change, not even by being opened.
pub(super) fn file_version(path: &Path) -> Result<usize, StoreError> {
    let read_only = OpenFlags::SQLITE_OPEN_READ_ONLY;
    version(&Connection::open_with_flags(path, read_only)?)
}

pub(super) fn connect(path: &Path) -> Result<Connection, StoreError> {
    let conn = Connection::open(path)?;
    // WAL: readers do not wait for the writer.
    conn.execute_batch("PRAGMA journal_mode = WAL;")?;
    Ok(conn)
}

pub(super) fn enable_foreign_keys(conn: &Connection) -> Result<(), StoreError> {
    Ok(conn.execute_batch("PRAGMA foreign_keys = ON;")?)
}

pub(super) fn version(conn: &Connection) -> Result<usize, StoreError> {
    let version: u32 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    Ok(version as usize)
}

fn update(
    conn: &mut Connection,
    path: &Path,
    backups: &Path,
    migrations: &[&str],
) -> Result<(), StoreError> {
    let current = version(conn)?;
    if current > 0 {
        back_up(conn, path, backups, current)?;
    }
    // Enforced references would delete the children of a table being rebuilt, so
    // they are off during the update and checked at its end. SQLite ignores this
    // switch inside a transaction.
    conn.execute_batch("PRAGMA foreign_keys = OFF;")?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    // Read again: another process may have updated it before the lock.
    let current = version(&tx)?;
    if current > migrations.len() {
        return Err(StoreError::TooNew);
    }
    for migration in &migrations[current..] {
        tx.execute_batch(migration)?;
    }
    if tx.prepare("PRAGMA foreign_key_check")?.exists([])? {
        return Err(StoreError::MigrationFailed);
    }
    tx.pragma_update(None, "user_version", migrations.len() as u32)?;
    Ok(tx.commit()?)
}

/// Copies the database to `<name>-v<version>.db`. Copying the file would miss what
/// is still in the WAL. The final name appears only when the copy is complete.
fn back_up(
    conn: &Connection,
    path: &Path,
    backups: &Path,
    version: usize,
) -> Result<(), StoreError> {
    let name = path.file_stem().unwrap_or_default().to_string_lossy();
    fs::create_dir_all(backups)?;
    let temporary = backups.join(format!("{name}.part"));
    if temporary.exists() {
        fs::remove_file(&temporary)?;
    }
    let target = temporary.to_str().ok_or(StoreError::InvalidValue)?;
    conn.execute("VACUUM INTO ?1", [target])?;
    fs::rename(&temporary, backups.join(format!("{name}-v{version}.db")))?;
    Ok(delete_old_backups(backups, &name)?)
}

fn delete_old_backups(backups: &Path, name: &str) -> std::io::Result<()> {
    let mut versions = Vec::new();
    for entry in fs::read_dir(backups)? {
        let file = entry?.file_name();
        versions.extend(file.to_str().and_then(|file| backup_version(file, name)));
    }
    versions.sort_unstable_by(|a, b| b.cmp(a));
    for version in versions.iter().skip(BACKUPS_KEPT) {
        fs::remove_file(backups.join(format!("{name}-v{version}.db")))?;
    }
    Ok(())
}

fn backup_version(file: &str, name: &str) -> Option<u32> {
    let version = file.strip_prefix(name)?.strip_prefix("-v")?;
    version.strip_suffix(".db")?.parse().ok()
}
