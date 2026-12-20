//! Signed updates. The key of these tests was made for them and thrown away:
//! only its public half and its signatures are in `fixtures/update/`.

use readyomu_lib::update::{self, UpdateInfo};
use serde_json::{Value, json};
use tauri::{Url, test::mock_builder};
use tauri_plugin_updater::{Update, UpdaterExt};

const FIXTURES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/update");
const ENDPOINT: &str =
    "https://github.com/EduardoViniciusJ/ReadYomu/releases/latest/download/latest.json";

fn fixture(name: &str) -> String {
    std::fs::read_to_string(format!("{FIXTURES}/{name}")).expect("fixture exists")
}

fn package() -> Vec<u8> {
    std::fs::read(format!("{FIXTURES}/package.bin")).expect("package exists")
}

/// The manifest of a release, as `latest.json` holds it.
fn manifest(version: &str, url: &str, signature: &str) -> Value {
    json!({
        "version": version,
        "notes": "Novidades",
        "pub_date": "2026-12-20T00:00:00Z",
        "platforms": { "test": { "url": url, "signature": fixture(signature) } }
    })
}

/// What the app would offer for `manifest`, checked with the test key.
fn offered(manifest: Value) -> Option<Update> {
    offered_with(manifest, &fixture("test.pub"))
}

fn offered_with(manifest: Value, pubkey: &str) -> Option<Update> {
    let app = mock_builder()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(tauri::generate_context!())
        .expect("app builds");
    let updater = app
        .updater_builder()
        .pubkey(pubkey)
        .target("test")
        .endpoints(vec![ENDPOINT.parse().unwrap()])
        .expect("https endpoint")
        .build()
        .expect("updater builds");
    updater.restore_update(manifest).expect("valid manifest")
}

fn refusal(update: &Update, bytes: &[u8]) -> &'static str {
    update::code(&update.verify(bytes).expect_err("must be refused"))
}

#[test]
fn a_package_signed_for_its_version_is_accepted() {
    let update = offered(manifest(
        "0.2.0",
        "https://example.invalid/p",
        "package.sig",
    ))
    .unwrap();
    assert!(update.verify(&package()).is_ok());
}

#[test]
fn a_package_with_a_wrong_signature_is_refused() {
    let update = offered(manifest("0.2.0", "https://example.invalid/p", "other.sig")).unwrap();
    assert_eq!(refusal(&update, &package()), "update_signature_invalid");
}

#[test]
fn a_changed_package_is_refused() {
    let update = offered(manifest(
        "0.2.0",
        "https://example.invalid/p",
        "package.sig",
    ))
    .unwrap();
    let mut changed = package();
    changed[0] ^= 1;
    assert_eq!(refusal(&update, &changed), "update_signature_invalid");
}

#[test]
fn a_signature_without_its_version_is_refused() {
    let update = offered(manifest(
        "0.2.0",
        "https://example.invalid/p",
        "unversioned.sig",
    ))
    .unwrap();
    assert_eq!(refusal(&update, &package()), "update_signature_invalid");
}

/// An old release, announced as new, must not be installed.
#[test]
fn a_signature_of_another_version_is_refused() {
    let update = offered(manifest(
        "0.3.0",
        "https://example.invalid/p",
        "package.sig",
    ))
    .unwrap();
    assert_eq!(refusal(&update, &package()), "update_signature_invalid");
}

#[test]
fn another_public_key_refuses_the_package() {
    let other = fixture("other.pub");
    let update = offered_with(
        manifest("0.2.0", "https://example.invalid/p", "package.sig"),
        &other,
    );
    assert_eq!(
        refusal(&update.unwrap(), &package()),
        "update_signature_invalid"
    );
}

#[test]
fn the_same_or_an_older_version_is_no_update() {
    // The app is 0.1.0 (tauri.conf.json).
    assert!(
        offered(manifest(
            "0.1.0",
            "https://example.invalid/p",
            "package.sig"
        ))
        .is_none()
    );
    assert!(
        offered(manifest(
            "0.0.9",
            "https://example.invalid/p",
            "package.sig"
        ))
        .is_none()
    );
}

#[test]
fn a_package_out_of_https_is_not_offered() {
    let http = offered(manifest("0.2.0", "http://example.invalid/p", "package.sig"));
    assert_eq!(update::accept(http).err(), Some("update_insecure"));
    let https = offered(manifest(
        "0.2.0",
        "https://example.invalid/p",
        "package.sig",
    ));
    assert!(update::accept(https).unwrap().is_some());
    assert!(matches!(update::accept(None), Ok(None)));
}

#[test]
fn only_https_endpoints_are_used() {
    let https: Url = ENDPOINT.parse().unwrap();
    let http: Url = "http://example.invalid/latest.json".parse().unwrap();
    assert_eq!(update::require_https(std::slice::from_ref(&https)), Ok(()));
    assert_eq!(
        update::require_https(&[https, http]),
        Err("update_insecure")
    );
    assert_eq!(update::require_https(&[]), Err("update_insecure"));
}

#[test]
fn the_window_sees_the_version_and_notes() {
    let update = offered(manifest(
        "0.2.0",
        "https://example.invalid/p",
        "package.sig",
    ))
    .unwrap();
    let info = UpdateInfo::from(&update);
    assert_eq!(
        serde_json::to_value(info).unwrap(),
        json!({ "version": "0.2.0", "notes": "Novidades" })
    );
}

#[test]
fn progress_is_a_whole_percent() {
    assert_eq!(update::percent(0, Some(200)), Some(0));
    assert_eq!(update::percent(99, Some(200)), Some(49));
    assert_eq!(update::percent(200, Some(200)), Some(100));
    assert_eq!(update::percent(300, Some(200)), Some(100));
    assert_eq!(update::percent(10, Some(0)), None);
    assert_eq!(update::percent(10, None), None);
}
