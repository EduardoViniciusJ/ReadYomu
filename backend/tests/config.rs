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

/// Same folder the app loads PDFium from (`import::pdfium_dir`).
#[test]
fn pdfium_ships_in_the_resource_folder() {
    let resources = read_json("tauri.conf.json")["bundle"]["resources"].clone();
    assert_eq!(resources["../target/pdfium/"], "pdfium/");
    let dir = readyomu_lib::import::pdfium_dir(std::path::Path::new("res"));
    assert_eq!(dir, std::path::Path::new("res").join("pdfium"));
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
    let granted = Value::from(vec![
        "core:event:allow-listen",
        "core:event:allow-unlisten",
        "core:window:allow-set-fullscreen",
        "allow-get-state",
        "allow-set-ui-language",
        "allow-set-ui-theme",
        "allow-set-reading-settings",
        "allow-set-speech-settings",
        "allow-set-marker-color",
        "allow-get-book-language",
        "allow-set-book-language",
        "allow-get-voice-genders",
        "allow-set-comfort-settings",
        "allow-get-citation",
        "allow-save-citation",
        "allow-format-citation",
        "allow-set-ui-scale",
        "allow-set-terminal-font-size",
        "allow-restore-preferences",
        "allow-open-data-dir",
        "allow-import-files",
        "allow-search-book",
        "allow-search-library",
        "allow-list-books",
        "allow-open-book",
        "allow-take-book-link",
        "allow-close-book",
        "allow-remove-book",
        "allow-list-collections",
        "allow-create-collection",
        "allow-rename-collection",
        "allow-delete-collection",
        "allow-set-book-in-collection",
        "allow-list-book-files",
        "allow-read-book-file",
        "allow-read-book-range",
        "allow-read-book-cover",
        "allow-read-book-opening",
        "allow-get-reading-position",
        "allow-save-reading-position",
        "allow-mark-read-until-here",
        "allow-set-reader-selection",
        "allow-place-passage",
        "allow-list-bookmarks",
        "allow-add-bookmark",
        "allow-delete-bookmark",
        "allow-open-external-link",
        "allow-list-highlights",
        "allow-create-highlight",
        "allow-set-highlight-color",
        "allow-set-highlight-note",
        "allow-move-highlight",
        "allow-mark-highlight-orphan",
        "allow-delete-highlight",
        "allow-save-word",
        "allow-list-words",
        "allow-update-word",
        "allow-set-word-learned",
        "allow-delete-word",
        "allow-export-vocabulary",
        "allow-get-color-names",
        "allow-set-color-name",
        "allow-list-notes",
        "allow-create-note",
        "allow-edit-note",
        "allow-delete-note",
        "allow-undo-note-edit",
        "allow-undo-highlight-edit",
        "allow-export-notes-markdown",
        "allow-export-notes-folder",
        "allow-get-notebook",
        "allow-set-notebook",
        "allow-get-pdf-view",
        "allow-set-pdf-view",
        "allow-start-ocr",
        "allow-cancel-ocr",
        "allow-get-ocr-status",
        "allow-get-ocr-page",
        "allow-list-ocr",
        "allow-open-ocr-settings",
        "allow-get-side-place",
        "allow-set-side-place",
        "allow-show-side",
        "allow-list-canvases",
        "allow-get-canvas",
        "allow-save-canvas",
        "allow-choose-canvas-image",
        "allow-add-canvas-image",
        "allow-read-canvas-image",
        "allow-export-canvas",
        "allow-record-reading",
        "allow-get-reading-stats",
        "allow-set-daily-goal",
        "allow-set-check-updates",
        "allow-updates-enabled",
        "allow-check-update",
        "allow-install-update",
        "allow-terminal-open",
        "allow-terminal-write",
        "allow-terminal-resize",
        "allow-terminal-close",
        "allow-dismiss-terminal-notice",
        "allow-ai-agents-status",
        "allow-ai-agent-command",
        "allow-set-ai-agent-path",
        "allow-list-ai-chats",
        "allow-forget-ai-chat",
        "allow-get-memory",
        "allow-approve-user-memory",
        "allow-delete-memory",
        "allow-set-user-memory-enabled",
        "allow-dismiss-memory-notice",
        "allow-translate",
        "allow-list-translators",
        "allow-set-translator",
        "allow-set-translation-hover",
        "allow-set-translation-target",
        "allow-list-offline-packages",
        "allow-download-offline-package",
        "allow-cancel-offline-download",
        "allow-remove-offline-package",
        "allow-look-up-word",
        "allow-list-dictionaries",
        "allow-import-dictionary",
        "allow-remove-dictionary",
        "allow-set-dictionary-enabled",
        "dialog:allow-open",
    ]);
    assert_eq!(cap["permissions"], granted);
}

/// Only Rust calls the updater: the window cannot check, download or install by itself.
#[test]
fn the_window_has_no_updater_nor_process_permission() {
    let cap = read_json("capabilities/main.json");
    let permissions = cap["permissions"].as_array().unwrap();
    assert!(permissions.iter().all(|p| {
        let p = p.as_str().unwrap();
        !p.starts_with("updater:") && !p.starts_with("process:")
    }));
}

#[test]
fn updates_come_from_github_over_https_signed_for_their_version() {
    let updater = read_json("tauri.conf.json")["plugins"]["updater"].clone();
    assert_eq!(
        updater["endpoints"],
        json!([
            "https://github.com/EduardoViniciusJ/ReadYomu/releases/latest/download/latest.json"
        ])
    );
    assert_eq!(updater["requireSignedVersion"], true);
    assert!(updater.get("dangerousInsecureTransportProtocol").is_none());
    // The author's public key; empty until it is made, which turns updates off.
    let pubkey = updater["pubkey"].as_str().expect("pubkey is a string");
    if !pubkey.is_empty() {
        use std::io::Read;
        let mut decoded = String::new();
        base64_decode(pubkey)
            .as_slice()
            .read_to_string(&mut decoded)
            .unwrap();
        assert!(decoded.starts_with("untrusted comment: minisign public key"));
    }
}

/// Standard base64, enough for a public key.
fn base64_decode(text: &str) -> Vec<u8> {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut bits = 0u32;
    let mut count = 0;
    let mut out = Vec::new();
    for byte in text.bytes().filter(|b| *b != b'=') {
        let value = ALPHABET.iter().position(|a| *a == byte).expect("base64") as u32;
        bits = (bits << 6) | value;
        count += 6;
        if count >= 8 {
            count -= 8;
            out.push((bits >> count) as u8);
        }
    }
    out
}

/// CDLA-Permissive-2.0 asks for its text to go with the data (deny.toml).
#[test]
fn the_license_of_the_certificate_list_ships_with_the_app() {
    let resources = read_json("tauri.conf.json")["bundle"]["resources"].clone();
    let file = "licenses/webpki-root-certs.txt";
    assert_eq!(resources[file], file);
    let text = std::fs::read_to_string(format!("{}/{file}", env!("CARGO_MANIFEST_DIR"))).unwrap();
    assert!(text.contains("Community Data License Agreement - Permissive - Version 2.0"));
    let notice =
        std::fs::read_to_string(format!("{}/../NOTICE", env!("CARGO_MANIFEST_DIR"))).unwrap();
    assert!(notice.contains("webpki-root-certs"));
}
