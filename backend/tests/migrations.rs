use std::{
    fs,
    path::{Path, PathBuf},
};

use readyomu_lib::store::{StoreError, migrations};
use rusqlite::Connection;

/// Empty data folder of one test, inside `target/`. Never the user's folder.
fn data_dir(test: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("migrations-{test}"));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn code<T: std::fmt::Debug>(result: Result<T, StoreError>) -> &'static str {
    result.expect_err("must fail").code()
}

const V1: &str = "CREATE TABLE notes (body TEXT NOT NULL); INSERT INTO notes VALUES ('mine');";
const V2: &str = "ALTER TABLE notes ADD COLUMN color TEXT;";
/// Changes data, then fails.
const BROKEN: &str = "DELETE FROM notes; CREATE TABLE notes (body TEXT);";

fn migrate(dir: &Path, list: &[&str]) -> Result<Connection, StoreError> {
    migrations::open(&dir.join("test.db"), &dir.join("backups"), list)
}

fn version(conn: &Connection) -> u32 {
    conn.query_row("PRAGMA user_version", [], |row| row.get(0))
        .unwrap()
}

fn notes(conn: &Connection) -> u32 {
    conn.query_row("SELECT count(*) FROM notes", [], |row| row.get(0))
        .unwrap()
}

fn backups(dir: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(dir.join("backups")) else {
        return Vec::new();
    };
    let mut names: Vec<_> = entries
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

#[test]
fn connections_use_wal_and_foreign_keys() {
    let dir = data_dir("pragmas");
    let conn = migrate(&dir, &[V1]).unwrap();
    let pragma = |name: &str| -> String {
        conn.query_row(&format!("PRAGMA {name}"), [], |row| {
            row.get::<_, rusqlite::types::Value>(0)
        })
        .map(|value| format!("{value:?}"))
        .unwrap()
    };
    assert_eq!(pragma("journal_mode"), r#"Text("wal")"#);
    assert_eq!(pragma("foreign_keys"), "Integer(1)");
}

#[test]
fn old_database_is_updated_with_its_data() {
    let dir = data_dir("update");
    drop(migrate(&dir, &[V1]).unwrap());
    let conn = migrate(&dir, &[V1, V2]).unwrap();
    assert_eq!(version(&conn), 2);
    let body: String = conn
        .query_row("SELECT body FROM notes WHERE color IS NULL", [], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(body, "mine");
}

#[test]
fn backup_is_made_before_the_update_and_holds_the_old_data() {
    let dir = data_dir("backup");
    drop(migrate(&dir, &[V1]).unwrap());
    drop(migrate(&dir, &[V1, V2]).unwrap());
    assert_eq!(backups(&dir), ["test-v1.db"]);
    let copy = Connection::open(dir.join("backups/test-v1.db")).unwrap();
    assert_eq!(version(&copy), 1);
    assert_eq!(notes(&copy), 1);
}

#[test]
fn backup_includes_what_is_still_in_the_wal() {
    let dir = data_dir("backup-wal");
    let open = migrate(&dir, &[V1]).unwrap();
    open.execute("INSERT INTO notes VALUES ('recent')", [])
        .unwrap();
    drop(migrate(&dir, &[V1, V2]).unwrap());
    let copy = Connection::open(dir.join("backups/test-v1.db")).unwrap();
    assert_eq!(notes(&copy), 2);
}

#[test]
fn opening_without_an_update_makes_no_backup() {
    let dir = data_dir("no-backup");
    drop(migrate(&dir, &[V1]).unwrap());
    drop(migrate(&dir, &[V1]).unwrap());
    assert!(backups(&dir).is_empty());
}

#[test]
fn only_the_last_three_backups_are_kept() {
    let dir = data_dir("three-backups");
    fs::create_dir_all(dir.join("backups")).unwrap();
    fs::write(dir.join("backups/not-ours.db"), "").unwrap();
    let mut list = vec![V1];
    for _ in 0..11 {
        drop(migrate(&dir, &list).unwrap());
        list.push("CREATE TABLE IF NOT EXISTS extra (id INTEGER);");
    }
    let expected = ["not-ours.db", "test-v10.db", "test-v8.db", "test-v9.db"];
    assert_eq!(backups(&dir), expected);
}

#[test]
fn failed_update_leaves_the_database_as_it_was() {
    let dir = data_dir("rollback");
    drop(migrate(&dir, &[V1]).unwrap());
    // V2 alone would work: the whole batch must go back.
    let result = migrate(&dir, &[V1, V2, BROKEN]);
    assert_eq!(code(result), "database_migration_failed");

    let conn = migrate(&dir, &[V1]).unwrap();
    assert_eq!(version(&conn), 1);
    assert_eq!(notes(&conn), 1);
    assert!(conn.prepare("SELECT color FROM notes").is_err());
}

#[test]
fn failed_update_can_be_retried() {
    let dir = data_dir("retry");
    drop(migrate(&dir, &[V1]).unwrap());
    assert!(migrate(&dir, &[V1, BROKEN]).is_err());
    assert!(migrate(&dir, &[V1, BROKEN]).is_err());
    assert_eq!(backups(&dir), ["test-v1.db"]);
    assert_eq!(version(&migrate(&dir, &[V1, V2]).unwrap()), 2);
}

#[test]
fn update_that_breaks_references_is_undone() {
    let dir = data_dir("references");
    let parent = "CREATE TABLE p (id INTEGER PRIMARY KEY); INSERT INTO p VALUES (1);
        CREATE TABLE c (p INTEGER NOT NULL REFERENCES p(id) ON DELETE CASCADE);
        INSERT INTO c VALUES (1);";
    // Rebuilding a table is how SQLite changes a column: no row may be lost.
    let rebuild = "CREATE TABLE p2 (id INTEGER PRIMARY KEY); INSERT INTO p2 SELECT id FROM p;
        DROP TABLE p; ALTER TABLE p2 RENAME TO p;";
    drop(migrate(&dir, &[parent]).unwrap());
    let conn = migrate(&dir, &[parent, rebuild]).unwrap();
    let children = |conn: &Connection| -> u32 {
        conn.query_row("SELECT count(*) FROM c", [], |row| row.get(0))
            .unwrap()
    };
    assert_eq!(children(&conn), 1);
    drop(conn);
    let result = migrate(&dir, &[parent, rebuild, "DELETE FROM p;"]);
    assert_eq!(code(result), "database_migration_failed");
    assert_eq!(children(&migrate(&dir, &[parent, rebuild]).unwrap()), 1);
}

#[test]
fn failed_backup_stops_the_update() {
    let dir = data_dir("backup-fails");
    drop(migrate(&dir, &[V1]).unwrap());
    fs::write(dir.join("backups"), "a file where the folder should be").unwrap();
    let result = migrate(&dir, &[V1, V2]);
    assert_eq!(code(result), "database_migration_failed");
    assert_eq!(version(&migrate(&dir, &[V1]).unwrap()), 1);
}

#[test]
fn newer_database_is_neither_opened_nor_changed() {
    let dir = data_dir("too-new");
    drop(migrate(&dir, &[V1, V2]).unwrap());
    let before = fs::read(dir.join("test.db")).unwrap();
    assert_eq!(code(migrate(&dir, &[V1])), "database_too_new");
    assert_eq!(fs::read(dir.join("test.db")).unwrap(), before);
    assert!(backups(&dir).is_empty());
}
