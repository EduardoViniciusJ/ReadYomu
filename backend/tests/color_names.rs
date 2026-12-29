//! The names of the highlight colors: kept in the database, and the commands of the window.

mod common;

use std::{fs, path::Path};

use common::{LOCAL_URL, TestApp, assert_denied_by_acl, data_dir};
use readyomu_domain::HighlightColor;
use readyomu_lib::store::{ColorNames, Store, migrations};
use serde_json::{Value, json};

fn store(dir: &Path) -> Store {
    Store::open(dir).unwrap()
}

fn names(list: &[(&'static str, &str)]) -> ColorNames {
    let owned = list
        .iter()
        .map(|(color, name)| (*color, (*name).to_owned()));
    owned.collect()
}

fn code(code: &str) -> Result<Value, Value> {
    Err(json!({ "code": code }))
}

fn get(app: &TestApp) -> Result<Value, Value> {
    app.invoke("get_color_names", json!({}))
}

fn set(app: &TestApp, color: &str, name: &str) -> Result<Value, Value> {
    app.invoke("set_color_name", json!({ "color": color, "name": name }))
}

// --- The database ---

#[test]
fn a_name_is_still_there_after_a_restart() {
    let dir = data_dir("color-names-restart");
    let first = store(&dir);
    assert_eq!(first.library.color_names().unwrap(), names(&[]));
    let library = &first.library;
    library
        .set_color_name(HighlightColor::Yellow, Some("Ideia"))
        .unwrap();
    // The new name takes the place of the old one.
    library
        .set_color_name(HighlightColor::Yellow, Some("Definição"))
        .unwrap();
    drop(first);
    assert_eq!(
        store(&dir).library.color_names().unwrap(),
        names(&[("yellow", "Definição")])
    );
}

#[test]
fn two_colors_may_have_the_same_name_and_each_loses_its_own() {
    let store = store(&data_dir("color-names-same"));
    for color in [HighlightColor::Green, HighlightColor::Pink] {
        store.library.set_color_name(color, Some("Dúvida")).unwrap();
    }
    let both = names(&[("green", "Dúvida"), ("pink", "Dúvida")]);
    assert_eq!(store.library.color_names().unwrap(), both);
    // Without a name already: nothing to take away.
    for color in [HighlightColor::Green, HighlightColor::Blue] {
        store.library.set_color_name(color, None).unwrap();
    }
    let one = names(&[("pink", "Dúvida")]);
    assert_eq!(store.library.color_names().unwrap(), one);
}

#[test]
fn a_database_of_the_version_before_keeps_its_highlights() {
    let dir = data_dir("color-names-upgrade");
    fs::create_dir_all(&dir).unwrap();
    let before = [
        include_str!("../src/store/library_v1.sql"),
        include_str!("../src/store/library_v2.sql"),
        include_str!("../src/store/library_v3.sql"),
        include_str!("../src/store/library_v4.sql"),
        include_str!("../src/store/library_v5.sql"),
        include_str!("../src/store/library_v6.sql"),
        include_str!("../src/store/library_v7.sql"),
        include_str!("../src/store/library_v8.sql"),
        include_str!("../src/store/library_v9.sql"),
        include_str!("../src/store/library_v10.sql"),
        include_str!("../src/store/library_v11.sql"),
        include_str!("../src/store/library_v12.sql"),
        include_str!("../src/store/library_v13.sql"),
        include_str!("../src/store/library_v14.sql"),
        include_str!("../src/store/library_v15.sql"),
    ];
    let path = dir.join("readyomu.db");
    let conn = migrations::open(&path, &dir.join("backups"), &before).unwrap();
    conn.execute_batch(
        r#"INSERT INTO books (id, file_hash, format, title, title_sort, created_at, updated_at)
            VALUES ('b', 'h', 'epub', 'Mine', 'mine', 1, 1);
           INSERT INTO highlights (id, book_id, segment, offset, anchor, quote, prefix, suffix, color, created_at, updated_at)
            VALUES ('x', 'b', 0, 0, '{"cfi":"epubcfi(/6/4!/4/2,/1:0,/1:9)"}', 'Text', '', '', 'pink', 1, 2);"#,
    )
    .unwrap();
    drop(conn);

    let store = store(&dir);
    let kept = store.library.highlights("b").unwrap();
    assert_eq!(kept.len(), 1);
    assert_eq!(kept[0].color, HighlightColor::Pink);
    assert_eq!(kept[0].passage.quote, "Text");
    let library = &store.library;
    library
        .set_color_name(HighlightColor::Pink, Some("Personagem"))
        .unwrap();
    assert_eq!(
        library.color_names().unwrap(),
        names(&[("pink", "Personagem")])
    );
    assert!(dir.join("backups/readyomu-v15.db").is_file());
}

// --- The window ---

#[test]
fn the_window_names_a_color_and_reads_the_names() {
    let app = TestApp::start(&data_dir("color-names-window"));
    assert_eq!(get(&app), Ok(json!({})));
    // Kept with single spaces; the answer has every name.
    let first = set(&app, "yellow", "  Definição ");
    assert_eq!(first, Ok(json!({ "yellow": "Definição" })));
    let both = json!({ "yellow": "Definição", "blue": "Main idea" });
    assert_eq!(set(&app, "blue", "Main\nidea"), Ok(both.clone()));
    assert_eq!(get(&app), Ok(both));
    let left = json!({ "blue": "Main idea" });
    assert_eq!(set(&app, "yellow", " "), Ok(left.clone()));
    assert_eq!(get(&app), Ok(left));
}

#[test]
fn bad_colors_and_names_are_refused_without_a_change() {
    let app = TestApp::start(&data_dir("color-names-refused"));
    let named = Ok(json!({ "green": "Dúvida" }));
    assert_eq!(set(&app, "green", "Dúvida"), named);
    for color in ["", "Green", "#00ff00", "purple"] {
        assert_eq!(set(&app, color, "x"), code("invalid_color"), "{color}");
    }
    let long = "a".repeat(31);
    assert_eq!(set(&app, "green", &long), code("color_name_too_long"));
    let hidden = set(&app, "green", "Ideia\u{200b}");
    assert_eq!(hidden, code("invalid_color_name"));
    assert_eq!(get(&app), named);
}

#[test]
fn other_windows_and_sites_cannot_reach_the_names() {
    let app = TestApp::start(&data_dir("color-names-acl"));
    let other = app.open("other");
    let body = json!({ "color": "green", "name": "x" });
    for cmd in ["get_color_names", "set_color_name"] {
        for (url, window) in [(LOCAL_URL, &other), ("https://example.com", &app.main())] {
            let denied = app.invoke_from(url, window, cmd, body.clone());
            // What a command missing from the manifest answers.
            let text = format!("{denied:?}");
            assert!(!text.contains("Command not found"), "{cmd}: {text}");
            assert_denied_by_acl(denied);
        }
    }
}
