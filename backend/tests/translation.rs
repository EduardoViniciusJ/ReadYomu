//! The commands that translate and choose who does it.

mod common;

use std::{fs, thread, time::Duration};

use common::{LOCAL_URL, assert_denied_by_acl, data_dir, invoke_on, translators::Fakes};
use readyomu_domain::TranslatorId::{Bing, Google, Offline};
use readyomu_lib::{
    net,
    translation::{Translation, opus_ct2_library},
};
use readyomu_translation::TranslationError;
use serde_json::{Value, json};

const WAIT: Duration = Duration::from_secs(20);

fn hi() -> Value {
    json!({ "text": " Hi. ", "from": "en", "to": "pt-BR", "kind": "sentence" })
}

fn choose(translator: &str, accept_online: bool) -> Value {
    json!({ "translator": translator, "acceptOnline": accept_online })
}

#[test]
fn a_new_user_translates_offline() {
    let fakes = Fakes::default();
    let app = fakes.app(&data_dir("translate-offline"));
    let expected = json!({
        "text": "<Hi.>",
        "senses": null,
        "from": "en",
        "to": "pt-BR",
        "translator": "offline",
        "skipped": []
    });
    assert_eq!(app.invoke("translate", hi()), Ok(expected));
    assert_eq!(fakes.calls(), [Offline]);
}

#[test]
fn bad_requests_reach_no_translator() {
    let fakes = Fakes::default();
    let app = fakes.app(&data_dir("translate-bad"));
    for (field, value, code) in [
        ("text", json!(""), "translation_text_empty"),
        ("text", json!(" \n "), "translation_text_empty"),
        ("text", json!("a".repeat(1001)), "translation_too_long"),
        ("from", json!("en&x=1"), "translation_invalid_language"),
        ("to", json!(""), "translation_invalid_language"),
        ("to", json!("english"), "translation_invalid_language"),
    ] {
        let mut body = hi();
        body[field] = value;
        let refused = app.invoke("translate", body);
        assert_eq!(refused, Err(json!({ "code": code })), "{field}");
    }
    let mut body = hi();
    body["kind"] = json!("paragraph");
    assert!(app.invoke("translate", body).is_err());
    assert_eq!(fakes.calls(), []);
}

#[test]
fn nothing_goes_online_before_the_notice_is_accepted() {
    let fakes = Fakes::default();
    let app = fakes.app(&data_dir("translate-notice"));
    let needed = Err(json!({ "code": "online_notice_needed" }));
    for id in ["google", "bing"] {
        assert_eq!(app.invoke("set_translator", choose(id, false)), needed);
    }
    let mut unknown = hi();
    unknown["from"] = Value::Null;
    assert!(app.invoke("translate", unknown).is_err());
    app.invoke("translate", hi()).unwrap();
    assert_eq!(fakes.calls(), [Offline]);

    let state = app
        .invoke("set_translator", choose("google", true))
        .unwrap();
    let chosen = json!({ "translator": "google", "onlineNoticeSeen": true, "hover": true });
    assert_eq!(state["translation"], chosen);
    assert_eq!(
        app.invoke("translate", hi()).unwrap()["translator"],
        "google"
    );
    // Once is enough.
    app.invoke("set_translator", choose("bing", false)).unwrap();
    assert_eq!(app.invoke("translate", hi()).unwrap()["translator"], "bing");
}

#[test]
fn the_choice_survives_a_restart() {
    let dir = data_dir("translate-restart");
    let fakes = Fakes::default();
    fakes
        .app(&dir)
        .invoke("set_translator", choose("bing", true))
        .unwrap();
    let again = fakes.app(&dir);
    let state = again.invoke("get_state", json!({})).unwrap();
    let chosen = json!({ "translator": "bing", "onlineNoticeSeen": true, "hover": true });
    assert_eq!(state["translation"], chosen);
    assert_eq!(
        again.invoke("translate", hi()).unwrap()["translator"],
        "bing"
    );
}

#[test]
fn a_preferences_file_without_a_valid_choice_translates_offline() {
    for (name, translation) in [
        ("old", ""),
        ("by-hand", r#", "translation": { "translator": "google" }"#),
    ] {
        let dir = data_dir(&format!("translate-file-{name}"));
        fs::create_dir_all(&dir).unwrap();
        let file = format!(r#"{{ "ui_language": "en"{translation} }}"#);
        fs::write(dir.join("preferences.json"), file).unwrap();
        let fakes = Fakes::default();
        let app = fakes.app(&dir);
        let state = app.invoke("get_state", json!({})).unwrap();
        assert_eq!(state["uiLanguage"], "en", "{name}: the rest is kept");
        assert_eq!(state["translation"]["translator"], "offline", "{name}");
        app.invoke("translate", hi()).unwrap();
        assert_eq!(fakes.calls(), [Offline], "{name}");
    }
}

#[test]
fn the_window_knows_who_failed_and_why() {
    let fakes = Fakes::default();
    let app = fakes.app(&data_dir("translate-skipped"));
    app.invoke("set_translator", choose("google", true))
        .unwrap();
    fakes.fail(Google, TranslationError::Blocked);
    fakes.fail(Bing, TranslationError::Unavailable);
    let answer = app.invoke("translate", hi()).unwrap();
    assert_eq!(answer["translator"], "offline");
    let skipped = json!([
        { "translator": "google", "code": "translator_blocked" },
        { "translator": "bing", "code": "translator_unavailable" }
    ]);
    assert_eq!(answer["skipped"], skipped);

    fakes.fail(Offline, TranslationError::ModelMissing);
    let refused = app.invoke("translate", hi());
    assert_eq!(refused, Err(json!({ "code": "translator_blocked" })));
}

#[test]
fn the_answer_of_the_translator_that_was_left_is_never_shown() {
    let fakes = Fakes::default();
    let app = fakes.app(&data_dir("translate-switch"));
    app.invoke("set_translator", choose("google", true))
        .unwrap();
    // First it answers; then it fails, and nobody online may take over.
    for fails in [false, true] {
        app.invoke("set_translator", choose("google", false))
            .unwrap();
        if fails {
            fakes.fail(Google, TranslationError::Unavailable);
        }
        let before = fakes.calls().len();
        let (began, go) = fakes.hold();
        let main = app.main();
        let asking = thread::spawn(move || invoke_on(LOCAL_URL, &main, "translate", hi()));
        began.recv_timeout(WAIT).unwrap();
        app.invoke("set_translator", choose("offline", false))
            .unwrap();
        go.send(()).unwrap();
        let outdated = Err(json!({ "code": "translation_outdated" }));
        assert_eq!(asking.join().unwrap(), outdated);
        assert_eq!(fakes.calls()[before..], [Google]);
    }
}

#[test]
fn a_slow_translation_does_not_hold_the_window() {
    let fakes = Fakes::default();
    let app = fakes.app(&data_dir("translate-thread"));
    let (began, go) = fakes.hold();
    let main = app.main();
    let asking = thread::spawn(move || {
        let answer = invoke_on(LOCAL_URL, &main, "translate", hi());
        (thread::current().id(), answer)
    });
    began.recv_timeout(WAIT).unwrap();
    // The window still gets answers, also from commands of the same kind.
    app.invoke("get_state", json!({})).unwrap();
    app.invoke("set_ui_language", json!({ "language": "en" }))
        .unwrap();
    go.send(()).unwrap();
    let (caller, answer) = asking.join().unwrap();
    assert!(answer.is_ok());
    // A command that is not async runs in the thread that called it.
    assert_ne!(fakes.threads()[0], caller);
    assert_ne!(fakes.threads()[0], thread::current().id());
}

#[test]
fn the_translators_are_listed_with_what_they_can_do() {
    let app = Fakes::default().app(&data_dir("translate-list"));
    let list = app.invoke("list_translators", json!({})).unwrap();
    assert_eq!(
        list[0],
        json!({
            "id": "offline",
            "state": "ready",
            "from": ["en"],
            "to": ["pt-BR", "pt-PT"],
            "detects": false
        })
    );
    for (at, id, state) in [(1, "google", "ready"), (2, "bing", "resting")] {
        assert_eq!(
            (&list[at]["id"], &list[at]["state"]),
            (&json!(id), &json!(state))
        );
        assert_eq!(list[at]["detects"], true);
        for (field, tag) in [
            ("from", "en"),
            ("from", "ja"),
            ("to", "pt-BR"),
            ("to", "zh-TW"),
        ] {
            assert!(
                list[at][field].as_array().unwrap().contains(&json!(tag)),
                "{tag}"
            );
        }
    }
    assert_eq!(list.as_array().unwrap().len(), 3);
}

#[test]
fn an_unknown_translator_is_refused_and_changes_nothing() {
    let app = Fakes::default().app(&data_dir("translate-unknown"));
    for id in ["other", "Google", ""] {
        assert!(
            app.invoke("set_translator", choose(id, true)).is_err(),
            "{id}"
        );
    }
    let state = app.invoke("get_state", json!({})).unwrap();
    assert_eq!(
        (&state["revision"], &state["translation"]["translator"]),
        (&json!(0), &json!("offline"))
    );
}

#[test]
fn other_windows_and_origins_cannot_translate() {
    let fakes = Fakes::default();
    let app = fakes.app(&data_dir("translate-acl"));
    let (other, main) = (app.open("other"), app.main());
    for (command, body) in [
        ("translate", hi()),
        ("list_translators", json!({})),
        ("set_translator", choose("offline", false)),
        ("list_offline_packages", json!({})),
        ("download_offline_package", json!({ "id": "en-pt" })),
        ("cancel_offline_download", json!({})),
        ("remove_offline_package", json!({ "id": "en-pt" })),
    ] {
        assert_denied_by_acl(app.invoke_from(LOCAL_URL, &other, command, body.clone()));
        assert_denied_by_acl(app.invoke_from("https://example.com", &main, command, body));
    }
    assert_eq!(fakes.calls(), []);
}

/// The certificates of the system, for one, may be impossible to read.
#[test]
fn the_app_opens_even_if_it_cannot_use_the_internet() {
    let broken = || net::builder().user_agent("\n").build();
    assert!(broken().is_err());
    let dir = data_dir("translate-no-client");
    let online = broken().map(|_| Vec::new());
    fs::create_dir_all(&dir).unwrap();
    let library = dir.join("opus_ct2.dll");
    fs::write(&library, "").unwrap();
    let translation = Translation::assemble(library, &dir, broken(), online);
    let app = common::app_with(&dir, translation);

    assert_eq!(app.invoke("list_books", json!({})), Ok(json!([])));
    let list = app.invoke("list_translators", json!({})).unwrap();
    assert_eq!(list.as_array().unwrap().len(), 1);
    assert_eq!(list[0]["id"], "offline");
    let missing = Err(json!({ "code": "translation_model_missing" }));
    assert_eq!(app.invoke("translate", hi()), missing);
    // Who had chosen an online one still has the one on this computer.
    app.invoke("set_translator", choose("google", true))
        .unwrap();
    assert_eq!(app.invoke("translate", hi()), missing);

    let packages = app.invoke("list_offline_packages", json!({})).unwrap();
    assert_eq!(packages[0]["installed"], false);
    let refused = app.invoke("download_offline_package", json!({ "id": "en-pt" }));
    assert!(refused.is_err());
}

/// What the installer takes. Only Windows has the engine for now.
#[test]
fn the_engine_and_its_licenses_are_in_the_resource_folder() {
    // The Tauri build copies `bundle.resources` next to the app's executable.
    let test_exe = std::env::current_exe().unwrap();
    let resources = test_exe.ancestors().nth(2).expect("target/<profile>");
    let library = opus_ct2_library(resources);
    let licenses = library.with_file_name("licenses");
    assert_eq!(library.is_file(), cfg!(windows), "{}", library.display());
    for name in ["CTranslate2", "oneDNN", "SentencePiece"] {
        let license = licenses.join(format!("{name}.txt"));
        assert_eq!(license.is_file(), cfg!(windows), "{name}");
    }
}

/// Not `translation_failed`: trying again would not help.
#[test]
fn without_the_library_the_offline_translator_is_not_available() {
    let dir = data_dir("translate-no-library");
    let library = opus_ct2_library(&dir);
    let translation = Translation::assemble(library, &dir, net::client(), Ok(Vec::new()));
    let app = common::app_with(&dir, translation);
    let list = app.invoke("list_translators", json!({})).unwrap();
    assert_eq!(list[0]["state"], "unavailable");
    let missing = Err(json!({ "code": "translation_engine_missing" }));
    assert_eq!(app.invoke("translate", hi()), missing);
}
