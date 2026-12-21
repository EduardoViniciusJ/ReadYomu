//! Where the sidecar looks for the app's data folder.

use std::{collections::HashMap, ffi::OsString, path::PathBuf};

use readyomu_mcp::args::{data_dir_arg, default_data_dir};

fn args(list: &[&str]) -> Vec<OsString> {
    list.iter().map(OsString::from).collect()
}

fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<OsString> {
    let vars: HashMap<String, OsString> = pairs
        .iter()
        .map(|(name, value)| (name.to_string(), OsString::from(value)))
        .collect();
    move |name| vars.get(name).cloned()
}

#[test]
fn no_arguments_means_the_default_folder() {
    assert_eq!(data_dir_arg(&args(&[])), Ok(None));
}

#[test]
fn the_folder_can_be_given() {
    let given = data_dir_arg(&args(&["--data-dir", "/tmp/ry"]));
    assert_eq!(given, Ok(Some(PathBuf::from("/tmp/ry"))));
}

#[test]
fn anything_else_is_refused() {
    for list in [
        &["--data-dir"][..],
        &["--data-dir", ""],
        &["--other"],
        &["--data-dir", "a", "--data-dir", "b"],
        &["--data-dir", "a", "extra"],
    ] {
        assert!(data_dir_arg(&args(list)).is_err(), "{list:?}");
    }
}

#[test]
fn the_default_folder_is_the_one_of_the_app_on_each_system() {
    let windows = default_data_dir(
        "windows",
        env(&[("APPDATA", r"C:\Users\ana\AppData\Roaming")]),
    );
    assert_eq!(
        windows,
        Some(PathBuf::from(r"C:\Users\ana\AppData\Roaming").join("com.readyomu.desktop"))
    );
    let mac = default_data_dir("macos", env(&[("HOME", "/Users/ana")]));
    assert_eq!(
        mac,
        Some(PathBuf::from(
            "/Users/ana/Library/Application Support/com.readyomu.desktop"
        ))
    );
    let linux = default_data_dir("linux", env(&[("HOME", "/home/ana")]));
    assert_eq!(
        linux,
        Some(PathBuf::from("/home/ana/.local/share/com.readyomu.desktop"))
    );
    let xdg = default_data_dir(
        "linux",
        env(&[("HOME", "/home/ana"), ("XDG_DATA_HOME", "/data")]),
    );
    assert_eq!(xdg, Some(PathBuf::from("/data/com.readyomu.desktop")));
}

#[test]
fn a_relative_xdg_folder_is_ignored() {
    let linux = default_data_dir(
        "linux",
        env(&[("HOME", "/home/ana"), ("XDG_DATA_HOME", "data")]),
    );
    assert_eq!(
        linux,
        Some(PathBuf::from("/home/ana/.local/share/com.readyomu.desktop"))
    );
}

#[test]
fn without_the_variables_the_folder_is_unknown() {
    assert_eq!(default_data_dir("windows", env(&[])), None);
    assert_eq!(default_data_dir("linux", env(&[])), None);
    assert_eq!(default_data_dir("macos", env(&[("HOME", "")])), None);
}
