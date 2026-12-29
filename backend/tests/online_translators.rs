//! What is sent to the online services and what is accepted back. The answers in
//! `fixtures/translators/` are real ones, to sentences invented for that.

mod common;

use std::{
    collections::HashMap,
    fs,
    path::Path,
    thread,
    time::{Duration, Instant},
};

use common::http_server::{Delivery, HttpServer, Received, Reply};
use readyomu_domain::TranslatorId::{Bing, Google, Offline};
use readyomu_lib::{
    engines::{
        Address, BingTranslator, GoogleTranslator, MAX_ONLINE_CHARS, OnlineService, Refusal,
        Resting,
    },
    net,
};
use readyomu_translation::{
    Request, Scope, TextKind, Translation, TranslationError, Translator, TranslatorState,
    Translators,
};
use tauri::Url;

const GOOGLE: &str = "/translate_a/single";
const BING_PAGE: &str = "/translator";
const BING: &str = "/ttranslatev3";

/// Short, so the tests of a silent service do not take long.
const PATIENCE: Duration = Duration::from_millis(1500);

fn address(server: &HttpServer) -> Address {
    Address::new(net::builder(), &server.url(""), PATIENCE).unwrap()
}

fn sentence<'a>(text: &'a str, from: Option<&'a str>, to: &'a str) -> Request<'a> {
    let kind = TextKind::Sentence;
    Request {
        text,
        from,
        to,
        kind,
    }
}

fn example(name: &str) -> Reply {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/translators");
    Reply::ok(fs::read(folder.join(name)).unwrap())
}

/// The part of the public page that has the temporary code, which lasts `ms`.
fn page(ms: u64) -> Reply {
    let html = format!(
        r#"<html><script>_G={{IG:"0A1B2C",EventID:"x"}};</script>
        <div id="tta" data-iid="translator.5023"></div>
        <script>var params_AbusePreventionHelper = [1790000000000,"a-code_1",{ms}];</script>"#
    );
    Reply::ok(html)
        .header("set-cookie", "MUID=one; path=/; secure")
        .header("set-cookie", "_EDGE_S=two; HttpOnly")
}

/// Both services, answering with their real examples.
fn setup() -> (HttpServer, GoogleTranslator, BingTranslator) {
    let server = HttpServer::start();
    server.serve(GOOGLE, example("google-sentence.json"));
    server.serve(BING_PAGE, page(3_600_000));
    server.serve(BING, example("bing-sentence.json"));
    let google = GoogleTranslator::new(address(&server));
    let bing = BingTranslator::new(address(&server));
    (server, google, bing)
}

/// Runs `check` with each service and the path its translations come from.
fn each(check: impl Fn(&HttpServer, &dyn OnlineService, &str)) {
    let (server, google, _) = setup();
    check(&server, &google, GOOGLE);
    let (server, _, bing) = setup();
    check(&server, &bing, BING);
}

fn fields(encoded: &str) -> HashMap<String, String> {
    let url = Url::parse(&format!("http://local/?{encoded}")).unwrap();
    url.query_pairs().into_owned().collect()
}

fn last(server: &HttpServer) -> Received {
    server.received().pop().expect("something was asked")
}

const HI: Request = Request {
    text: "Hi.",
    from: Some("en"),
    to: "pt",
    kind: TextKind::Sentence,
};

#[test]
fn google_gets_only_the_text_and_the_languages() {
    let (server, google, _) = setup();
    let text = "\"Wait!\" she said & left; it’s 50% off? #não";
    google.ask(&sentence(text, Some("en"), "pt-BR")).unwrap();

    let asked = last(&server);
    assert_eq!(
        (asked.method.as_str(), asked.path.as_str()),
        ("GET", GOOGLE)
    );
    let expected = [
        ("client", "gtx"),
        ("sl", "en"),
        ("tl", "pt"),
        ("dt", "t"),
        ("q", text),
    ];
    let expected = expected.map(|(name, value)| (name.to_owned(), value.to_owned()));
    assert_eq!(fields(&asked.query), HashMap::from(expected));
    assert_says_who_it_is(&asked);
}

#[test]
fn bing_gets_the_code_of_its_own_page() {
    let (server, _, bing) = setup();
    let text = "\"Wait!\" she said & left; it’s 50% off? #não";
    bing.ask(&sentence(text, Some("en"), "pt-BR")).unwrap();
    assert_eq!(server.paths(), [BING_PAGE, BING]);
    assert!(
        server.received()[0].query.is_empty(),
        "the page does not get the text"
    );

    let asked = last(&server);
    assert_eq!(asked.method, "POST");
    let query = fields(&asked.query);
    assert_eq!(
        (query["IG"].as_str(), query["IID"].as_str()),
        ("0A1B2C", "translator.5023")
    );
    let expected = [
        ("fromLang", "en"),
        ("to", "pt"),
        ("text", text),
        ("token", "a-code_1"),
        ("key", "1790000000000"),
    ];
    let expected = expected.map(|(name, value)| (name.to_owned(), value.to_owned()));
    assert_eq!(fields(&asked.body), HashMap::from(expected));
    assert_eq!(asked.headers["cookie"], "MUID=one; _EDGE_S=two");
    for asked in server.received() {
        assert_says_who_it_is(&asked);
    }
}

fn assert_says_who_it_is(asked: &Received) {
    let expected = concat!("ReadYomu/", env!("CARGO_PKG_VERSION"));
    assert_eq!(asked.headers["user-agent"], expected);
    assert!(!asked.headers.contains_key("referer"));
    assert!(!asked.headers.contains_key("origin"));
}

#[test]
fn the_code_of_bing_is_reused_until_it_expires() {
    let (server, _, bing) = setup();
    for _ in 0..3 {
        bing.ask(&HI).unwrap();
    }
    assert_eq!(server.paths(), [BING_PAGE, BING, BING, BING]);

    let (server, _, bing) = setup();
    server.serve(BING_PAGE, page(0));
    for _ in 0..2 {
        bing.ask(&HI).unwrap();
    }
    assert_eq!(server.paths(), [BING_PAGE, BING, BING_PAGE, BING]);
}

#[test]
fn a_refused_code_of_bing_is_not_used_again() {
    let (server, _, bing) = setup();
    server.serve(BING, Reply::new(500, ""));
    assert_eq!(bing.ask(&HI), Err(Refusal::Unavailable));
    server.serve(BING, example("bing-sentence.json"));
    assert!(bing.ask(&HI).is_ok());
    // One refusal, one request: it only asks again when the user does.
    assert_eq!(server.paths(), [BING_PAGE, BING, BING_PAGE, BING]);
}

#[test]
fn a_page_of_bing_without_the_code_is_a_broken_answer() {
    let (server, _, bing) = setup();
    for html in [
        "",
        "<html></html>",
        "IG:\"0A\" params_AbusePreventionHelper = [1",
    ] {
        server.serve(BING_PAGE, Reply::ok(html));
        assert_eq!(bing.ask(&HI), Err(Refusal::Broken), "{html}");
    }
    assert!(!server.paths().contains(&BING.to_owned()));
}

#[test]
fn a_blocked_page_of_bing_is_a_block() {
    let (server, _, bing) = setup();
    server.serve(BING_PAGE, Reply::new(429, "").header("retry-after", "90"));
    let wait = Some(Duration::from_secs(90));
    assert_eq!(bing.ask(&HI), Err(Refusal::Blocked { wait }));
    assert_eq!(server.paths(), [BING_PAGE]);
}

#[test]
fn the_languages_get_the_names_each_service_uses() {
    for (from, to, google_names, bing_names) in [
        (Some("en"), "pt", ("en", "pt"), ("en", "pt")),
        (Some("en-GB"), "pt-PT", ("en", "pt-PT"), ("en", "pt-PT")),
        (Some("pt-BR"), "zh-CN", ("pt", "zh-CN"), ("pt", "zh-Hans")),
        (Some("ja"), "zh-TW", ("ja", "zh-TW"), ("ja", "zh-Hant")),
        (None, "pt-BR", ("auto", "pt"), ("auto-detect", "pt")),
        (Some("EN"), "pt-pt", ("en", "pt-PT"), ("en", "pt-PT")),
        (Some("En-us"), "PT-br", ("en", "pt"), ("en", "pt")),
        (Some("JA"), "zh", ("ja", "zh-CN"), ("ja", "zh-Hans")),
        (Some("ja"), "zh-cn", ("ja", "zh-CN"), ("ja", "zh-Hans")),
        (Some("ja"), "zh-Hans", ("ja", "zh-CN"), ("ja", "zh-Hans")),
        (Some("ja"), "zh-SG", ("ja", "zh-CN"), ("ja", "zh-Hans")),
        // The script says more than the region.
        (Some("ja"), "zh-Hans-HK", ("ja", "zh-CN"), ("ja", "zh-Hans")),
        (Some("ja"), "zh-Hant", ("ja", "zh-TW"), ("ja", "zh-Hant")),
        (Some("ja"), "zh-Hant-TW", ("ja", "zh-TW"), ("ja", "zh-Hant")),
        (Some("ja"), "ZH-hk", ("ja", "zh-TW"), ("ja", "zh-Hant")),
        (Some("zh-MO"), "en", ("zh-TW", "en"), ("zh-Hant", "en")),
    ] {
        let (server, google, bing) = setup();
        let request = sentence("Hi.", from, to);
        assert!(google.supports(from, to), "{from:?} {to}");
        assert!(bing.supports(from, to), "{from:?} {to}");
        google.ask(&request).unwrap();
        let sent = fields(&last(&server).query);
        assert_eq!((sent["sl"].as_str(), sent["tl"].as_str()), google_names);
        bing.ask(&request).unwrap();
        let sent = fields(&last(&server).body);
        assert_eq!((sent["fromLang"].as_str(), sent["to"].as_str()), bing_names);
    }
}

#[test]
fn only_known_languages_are_accepted() {
    each(|server, service, _| {
        assert!(service.supports(Some("en"), "pt-BR"));
        assert!(service.supports(Some("pt"), "en"));
        assert!(service.supports(Some("ja"), "pt"));
        assert!(service.supports(None, "pt"));
        assert!(!service.supports(Some("en"), "xx"));
        assert!(!service.supports(Some("xx"), "pt"));
        assert!(!service.supports(Some("en"), "pt&q=other"));
        assert!(!service.supports(Some("en"), ""));
        assert!(
            !service.supports(Some("pt-BR"), "pt"),
            "nothing to translate"
        );
        assert!(!service.supports(Some("zh-Hant"), "zh-HK"), "the same one");
        assert!(service.supports(Some("zh-Hant"), "zh-Hans"));
        assert_eq!(server.paths(), [""; 0], "asking about it asks nobody");
    });
}

fn plain(text: &str, detected: &str) -> Result<Translation, Refusal> {
    Ok(Translation {
        text: text.to_owned(),
        senses: None,
        detected: Some(detected.to_owned()),
        pronunciation: None,
    })
}

#[test]
fn the_real_answers_of_google_are_read() {
    let (server, google, _) = setup();
    for (file, text) in [
        ("google-word.json", "foi"),
        (
            "google-sentence.json",
            "Sentaram-se na margem do rio e dividiram um sanduíche.",
        ),
        (
            "google-pieces.json",
            "\"Espere!\" ela disse. \"Você esqueceu seu guarda-chuva e seu chapéu.\"",
        ),
    ] {
        server.serve(GOOGLE, example(file));
        assert_eq!(google.ask(&HI), plain(text, "en"), "{file}");
    }
}

fn word<'a>(text: &'a str) -> Request<'a> {
    Request {
        text,
        from: Some("en"),
        to: "pt-BR",
        kind: TextKind::Word,
    }
}

#[test]
fn google_is_asked_for_the_senses_only_of_a_word() {
    let (server, google, _) = setup();
    server.serve(GOOGLE, example("google-word.json"));
    google.ask(&word("went")).unwrap();
    assert!(last(&server).query.contains("dt=t&dt=bd"));
    let read = google.ask(&sentence("Went.", Some("en"), "pt")).unwrap();
    assert!(!last(&server).query.contains("dt=bd"));
    assert_eq!(read.senses, None);
}

#[test]
fn the_real_senses_of_google_are_read() {
    let (server, google, _) = setup();
    server.serve(GOOGLE, example("google-word.json"));
    let went = google.ask(&word("went")).unwrap().senses.unwrap();
    assert_eq!(
        (went.word.as_str(), went.base.as_deref()),
        ("went", Some("go"))
    );
    assert_eq!(went.credit.name, "Google");
    assert_eq!(went.chosen, None);
    assert_eq!(went.entries[0].pos.as_deref(), Some("verb"));
    assert_eq!(went.entries[0].senses[0].text, "ir");
    assert_eq!(
        went.entries[0].senses[0].hint.as_deref(),
        Some("leave, run, wend")
    );

    server.serve(GOOGLE, example("google-senses.json"));
    let bank = google.ask(&word("Bank")).unwrap().senses.unwrap();
    assert_eq!(bank.base, None);
    let classes: Vec<_> = bank
        .entries
        .iter()
        .map(|entry| entry.pos.as_deref())
        .collect();
    assert_eq!(classes, [Some("noun"), Some("adj"), Some("verb")]);
    let texts: Vec<_> = bank.entries[0]
        .senses
        .iter()
        .map(|sense| sense.text.as_str())
        .collect();
    assert_eq!(texts[..3], ["banco", "margem", "ribanceira"]);
    let bank = &bank.entries[0].senses[6];
    assert_eq!(
        (bank.text.as_str(), bank.hint.as_deref()),
        ("casa bancária", None)
    );
}

#[test]
fn a_word_of_another_writing_comes_with_how_it_is_read() {
    let (server, google, _) = setup();
    let answer = |translated: &str, original: &str, read: &str| {
        Reply::ok(format!(
            r#"[[["{translated}","{original}",null,null,2],[null,null,null,"{read}"]],null,"ja"]"#
        ))
    };
    server.serve(GOOGLE, answer("school", "学校", "Gakkō"));
    let school = google.ask(&word("学校")).unwrap();
    assert!(last(&server).query.contains("dt=rm"));
    assert_eq!(school.pronunciation.as_deref(), Some("Gakkō"));
    assert_eq!(school.text, "school");

    // In latin letters the word already says how it is read.
    for original in ["water", "Straße", "tiếng"] {
        server.serve(GOOGLE, answer("água", original, "ˈwôdər"));
        let read = google.ask(&word(original)).unwrap();
        assert_eq!(read.pronunciation, None, "{original}");
    }

    server.serve(GOOGLE, answer("A school.", "学校。", "Gakkō."));
    let read = google.ask(&sentence("学校。", Some("ja"), "en")).unwrap();
    assert!(!last(&server).query.contains("dt=rm"));
    assert_eq!(read.pronunciation, None);
}

#[test]
fn senses_google_does_not_send_are_no_error() {
    let (server, google, _) = setup();
    for senses in [
        "null",
        "[]",
        "{}",
        "[[]]",
        "[[\"verb\"]]",
        "[[1,2,3,4]]",
        "[[\"noun\",[],[[null]],\"x\"]]",
    ] {
        let answer = format!("[[[\"foi\",\"went\"]],{senses},\"en\"]");
        server.serve(GOOGLE, Reply::ok(answer.as_bytes()));
        assert_eq!(google.ask(&word("went")), plain("foi", "en"), "{senses}");
    }
}

#[test]
fn the_real_answers_of_bing_are_read() {
    let (server, _, bing) = setup();
    for (file, text) in [
        ("bing-word.json", "banco"),
        (
            "bing-sentence.json",
            "\"Espere!\" ela disse. \"Você esqueceu seu guarda-chuva e seu chapéu.\"",
        ),
    ] {
        server.serve(BING, example(file));
        assert_eq!(bing.ask(&HI), plain(text, "en"), "{file}");
    }
}

#[test]
fn a_service_that_blocks_the_app_is_told_apart() {
    each(|server, service, path| {
        let blocked = |wait| Err(Refusal::Blocked { wait });
        server.serve(path, Reply::new(429, ""));
        assert_eq!(service.ask(&HI), blocked(None));
        server.serve(path, Reply::new(403, ""));
        assert_eq!(service.ask(&HI), blocked(None));

        let later = |value: &str| Reply::new(429, "").header("retry-after", value);
        server.serve(path, later("120"));
        assert_eq!(service.ask(&HI), blocked(Some(Duration::from_secs(120))));
        for unreadable in ["soon", "-1", "Wed, 21 Oct 2026 07:28:00 GMT"] {
            server.serve(path, later(unreadable));
            assert_eq!(service.ask(&HI), blocked(None), "{unreadable}");
        }
    });
}

#[test]
fn a_redirect_is_a_block_and_the_text_does_not_follow_it() {
    each(|server, service, path| {
        let elsewhere = Reply::new(302, "").header("location", server.url("/elsewhere"));
        server.serve(path, elsewhere);
        assert_eq!(service.ask(&HI), Err(Refusal::Blocked { wait: None }));
        assert!(!server.paths().contains(&"/elsewhere".to_owned()));
        assert!(server.paths().contains(&path.to_owned()));
    });
}

#[test]
fn bing_can_refuse_inside_a_good_answer() {
    let (server, _, bing) = setup();
    for (body, refusal) in [
        (r#"{"ShowCaptcha":true}"#, Refusal::Blocked { wait: None }),
        (
            r#"{"statusCode":429,"errorMessage":""}"#,
            Refusal::Blocked { wait: None },
        ),
        (r#"{"statusCode":400,"errorMessage":""}"#, Refusal::Broken),
    ] {
        server.serve(BING, Reply::ok(body));
        assert_eq!(bing.ask(&HI), Err(refusal), "{body}");
    }
}

#[test]
fn a_service_that_fails_is_unavailable() {
    each(|server, service, path| {
        for status in [404, 500, 503] {
            server.serve(path, Reply::new(status, "[]"));
            assert_eq!(service.ask(&HI), Err(Refusal::Unavailable), "{status}");
        }
        server.serve(path, Reply::ok("[[[\"Oi\"").delivered(Delivery::Cut(3)));
        assert_eq!(service.ask(&HI), Err(Refusal::Unavailable), "cut");
        assert!(server.paths().contains(&path.to_owned()));
    });
}

#[test]
fn nobody_waits_long_for_a_silent_service() {
    each(|server, service, path| {
        server.serve(path, Reply::ok("[[[\"Oi\"").delivered(Delivery::Silent(3)));
        let start = Instant::now();
        assert_eq!(service.ask(&HI), Err(Refusal::Unavailable));
        assert!(start.elapsed() < PATIENCE * 4);
        assert!(server.paths().contains(&path.to_owned()));
    });
}

/// In a slow connection the page takes longer than a translation, as it is much bigger.
#[test]
fn a_page_of_bing_that_keeps_coming_has_more_time() {
    let (server, _, bing) = setup();
    let slow = Delivery::Slow(6, PATIENCE / 3);
    server.serve(BING_PAGE, page(3_600_000).delivered(slow));
    let start = Instant::now();
    assert!(bing.ask(&HI).is_ok());
    assert!(start.elapsed() > PATIENCE);
}

#[test]
fn a_page_of_bing_that_stops_coming_has_not() {
    let half = Delivery::Silent(100);
    for delivery in [half, Delivery::Late(PATIENCE * 4)] {
        let (server, _, bing) = setup();
        server.serve(BING_PAGE, page(3_600_000).delivered(delivery));
        let start = Instant::now();
        assert_eq!(bing.ask(&HI), Err(Refusal::Unavailable));
        assert!(start.elapsed() < PATIENCE * 2);
    }
}

#[test]
fn a_page_of_bing_that_never_ends_is_given_up() {
    let (server, _, bing) = setup();
    let slow = Delivery::Slow(60, PATIENCE / 3);
    server.serve(BING_PAGE, page(3_600_000).delivered(slow));
    let start = Instant::now();
    assert_eq!(bing.ask(&HI), Err(Refusal::Unavailable));
    assert!(start.elapsed() < Duration::from_secs(12));
}

/// Five requests that arrive while the page of Bing takes its time to answer `page`.
/// Returns what they got and how often the page was asked for.
fn together(page: Reply, answer: Reply) -> (Vec<Result<Translation, TranslationError>>, usize) {
    let (server, _, bing) = setup();
    server.serve(BING_PAGE, page.delivered(Delivery::Late(PATIENCE / 2)));
    server.serve(BING, answer);
    let bing = Resting::new(bing, Instant::now);
    let answers = thread::scope(|scope| {
        let asking: Vec<_> = (0..5)
            .map(|_| scope.spawn(|| bing.translate(&HI)))
            .collect();
        asking.into_iter().map(|one| one.join().unwrap()).collect()
    });
    let pages = server.paths();
    let pages = pages.iter().filter(|path| *path == BING_PAGE).count();
    (answers, pages)
}

#[test]
fn who_waited_for_the_page_of_bing_gets_the_same_failure() {
    let good = || example("bing-sentence.json");
    for (page, error) in [
        (Reply::new(429, ""), TranslationError::Blocked),
        (Reply::new(500, ""), TranslationError::Unavailable),
    ] {
        let (answers, pages) = together(page, good());
        assert_eq!(answers, vec![Err(error); 5]);
        assert_eq!(pages, 1, "{error:?}: the page was asked for again");
    }
}

#[test]
fn a_translation_that_is_refused_does_not_ask_for_the_page_again() {
    let (answers, pages) = together(page(3_600_000), Reply::new(429, ""));
    assert_eq!(answers, vec![Err(TranslationError::Blocked); 5]);
    assert_eq!(pages, 1);
}

#[test]
fn who_waited_for_the_page_of_bing_uses_the_same_code() {
    let (answers, pages) = together(page(0), example("bing-sentence.json"));
    assert!(answers.iter().all(Result::is_ok));
    assert_eq!(pages, 1, "even if the code lasts almost nothing");
}

#[test]
fn a_giant_answer_is_not_read_to_the_end() {
    let giant = vec![b' '; 8 * 1024 * 1024];
    // The last one never ends: reading all of it would run out of time instead.
    let endless = Delivery::Endless(giant.len());
    for delivery in [Delivery::Whole, Delivery::Unsized, endless] {
        each(|server, service, path| {
            server.serve(path, Reply::ok(giant.clone()).delivered(delivery));
            assert_eq!(service.ask(&HI), Err(Refusal::Broken));
        });
        let (server, _, bing) = setup();
        server.serve(BING_PAGE, Reply::ok(giant.clone()).delivered(delivery));
        assert_eq!(bing.ask(&HI), Err(Refusal::Broken), "the page");
    }
}

#[test]
fn an_answer_that_is_not_a_translation_is_broken() {
    let deep = "[".repeat(100_000);
    let bodies: [&[u8]; 12] = [
        b"",
        b"<html>Hello</html>",
        b"null",
        b"{}",
        b"[]",
        b"[[]]",
        b"[null,null,\"en\"]",
        b"[[[null,\"Hi.\"]],null,\"en\"]",
        b"[[[\"  \",\"Hi.\"]],null,\"en\"]",
        b"[{\"translations\":[]}]",
        b"[{\"translations\":[{\"text\":\" \"}]}]",
        b"\xff\xfe",
    ];
    each(|server, service, path| {
        for body in bodies.into_iter().chain([deep.as_bytes()]) {
            server.serve(path, Reply::ok(body));
            let shown = String::from_utf8_lossy(&body[..body.len().min(40)]);
            assert_eq!(service.ask(&HI), Err(Refusal::Broken), "{shown}");
        }
    });
}

#[test]
fn a_text_that_is_too_long_is_not_sent() {
    each(|server, service, _| {
        let longest = "ã".repeat(MAX_ONLINE_CHARS);
        assert!(service.ask(&sentence(&longest, Some("en"), "pt")).is_ok());
        let asked = server.paths().len();
        let longer = format!("{longest}a");
        let refused = service.ask(&sentence(&longer, Some("en"), "pt"));
        assert_eq!(refused, Err(Refusal::TooLong));
        assert_eq!(server.paths().len(), asked);
    });
}

/// The offline translator of someone who did not download it.
struct NoModel;

impl Translator for NoModel {
    fn id(&self) -> readyomu_domain::TranslatorId {
        Offline
    }

    fn version(&self) -> &str {
        "1"
    }

    fn state(&self) -> TranslatorState {
        TranslatorState::NeedsModel
    }

    fn supports(&self, from: Option<&str>, _: &str) -> bool {
        from.is_some()
    }

    fn translate(&self, _: &Request) -> Result<Translation, TranslationError> {
        Err(TranslationError::ModelMissing)
    }
}

#[test]
fn nothing_is_sent_out_unless_an_online_translator_was_chosen() {
    let (server, google, bing) = setup();
    let translators = Translators::new(vec![
        Box::new(Resting::new(google, Instant::now)),
        Box::new(Resting::new(bing, Instant::now)),
        Box::new(NoModel),
    ]);
    // The worst case: the offline one fails or lacks the languages.
    for request in [
        HI,
        sentence("Hi.", None, "pt"),
        sentence("Oi.", Some("pt"), "en"),
    ] {
        let refused = [
            translators.translate(Offline, Scope::Chosen, &request),
            translators.translate(Offline, Scope::OfflineOnly, &request),
            translators.translate(Google, Scope::OfflineOnly, &request),
            translators.translate(Bing, Scope::OfflineOnly, &request),
        ];
        assert!(refused.iter().all(Result::is_err));
    }
    // Not even the page of the temporary code.
    assert_eq!(server.paths(), [""; 0]);

    assert!(translators.translate(Google, Scope::Chosen, &HI).is_ok());
    assert_eq!(server.paths(), [GOOGLE]);
    assert!(translators.translate(Bing, Scope::Chosen, &HI).is_ok());
    assert_eq!(server.paths(), [GOOGLE, BING_PAGE, BING]);
}
