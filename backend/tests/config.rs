use serde_json::{Value, json};

fn read_json(path: &str) -> Value {
    let full = format!("{}/{path}", env!("CARGO_MANIFEST_DIR"));
    let text = std::fs::read_to_string(&full).expect("config file exists");
    serde_json::from_str(&text).expect("valid JSON")
}

fn security() -> Value {
    read_json("tauri.conf.json")["app"]["security"].clone()
}

#[test]
fn identifier_matches_domain_constant() {
    let conf = read_json("tauri.conf.json");
    assert_eq!(conf["identifier"], readyomu_domain::APP_IDENTIFIER);
}

#[test]
fn production_csp_is_strict() {
    let csp = security()["csp"].as_str().expect("csp is set").to_owned();
    assert!(csp.contains("default-src 'none'"));
    assert!(!csp.contains("unsafe-inline"));
    assert!(!csp.contains("unsafe-eval"));
    assert!(csp.contains("object-src 'none'"));
}

#[test]
fn dev_csp_never_allows_inline_scripts() {
    let dev = security()["devCsp"]
        .as_str()
        .expect("devCsp is set")
        .to_owned();
    let script = dev
        .split(';')
        .find(|d| d.trim().starts_with("script-src"))
        .unwrap();
    assert!(!script.contains("unsafe-inline"));
    assert!(!dev.contains("unsafe-eval"));
}

#[test]
fn main_capability_is_local_and_minimal() {
    let cap = read_json("capabilities/main.json");
    assert_eq!(cap["local"], true);
    assert_eq!(cap["windows"], json!(["main"]));
    let granted = json!([
        "core:event:allow-listen",
        "core:event:allow-unlisten",
        "allow-get-state",
        "allow-set-ui-language",
        "allow-set-ui-theme",
        "allow-import-files",
        "allow-search-book",
        "allow-list-books",
        "allow-open-book",
        "allow-remove-book",
        "allow-list-book-files",
        "allow-read-book-file",
        "allow-read-book-range",
        "allow-get-reading-position",
        "allow-save-reading-position"
    ]);
    assert_eq!(cap["permissions"], granted);
}
