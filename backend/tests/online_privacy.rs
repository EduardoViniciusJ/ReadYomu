//! The text of the book never gets to a log or to an error. Alone in its program,
//! because it listens to everything any library logs.

mod common;

use std::{sync::Mutex, time::Duration};

use common::http_server::{Delivery, HttpServer, Reply};
use log::{LevelFilter, Log, Metadata, Record};
use readyomu_lib::{
    engines::{Address, BingTranslator, GoogleTranslator, OnlineService},
    net,
};
use readyomu_translation::{Request, TextKind};

struct Listener(Mutex<Vec<String>>);

static LISTENER: Listener = Listener(Mutex::new(Vec::new()));

impl Log for Listener {
    fn enabled(&self, _: &Metadata) -> bool {
        true
    }

    fn log(&self, record: &Record) {
        let line = format!("{} {}", record.target(), record.args());
        self.0.lock().unwrap().push(line);
    }

    fn flush(&self) {}
}

/// Only letters, so it looks the same in an address.
const SECRET: &str = "xylophonewhisper";
const ANSWER: &str = "xilofonesussurro";

#[test]
fn the_text_never_gets_to_a_log_or_an_error() {
    log::set_logger(&LISTENER).unwrap();
    log::set_max_level(LevelFilter::Trace);
    log::error!("the listener works");

    let server = HttpServer::start();
    let page =
        r#"IG:"0A" data-iid="translator.1" params_AbusePreventionHelper = [1,"code",3600000]"#;
    server.serve("/translator", Reply::ok(page));
    let google = format!(r#"[[["{ANSWER}","{SECRET}"]],null,"en"]"#);
    let bing = format!(r#"[{{"translations":[{{"text":"{ANSWER}","to":"pt"}}]}}]"#);
    let broken = format!("<html>{SECRET} {ANSWER}");
    let mut answers = 0;
    for reply in [
        Reply::ok(google),
        Reply::ok(bing),
        Reply::ok(broken.clone()),
        Reply::ok(broken.clone()).delivered(Delivery::Cut(20)),
        Reply::ok(broken.clone()).delivered(Delivery::Silent(20)),
        Reply::new(302, "").header("location", server.url(&format!("/{SECRET}"))),
        Reply::new(429, broken.clone()),
        Reply::new(500, broken),
    ] {
        server.serve("/translate_a/single", reply.clone());
        server.serve("/ttranslatev3", reply);
        answers += ask_both(&server.url(""));
    }
    assert_eq!(answers, 2, "one good answer of each");
    // Nobody listens there.
    ask_both("http://127.0.0.1:1");

    let lines = LISTENER.0.lock().unwrap();
    assert!(
        lines
            .iter()
            .any(|line| line.ends_with("the listener works"))
    );
    for line in lines.iter() {
        assert!(!leaks(line), "{line}");
    }
}

/// Asks both services and says how many translated. Their errors are checked here.
fn ask_both(base: &str) -> usize {
    let address = || Address::new(net::builder(), base, Duration::from_millis(500)).unwrap();
    let services: [Box<dyn OnlineService>; 2] = [
        Box::new(GoogleTranslator::new(address())),
        Box::new(BingTranslator::new(address())),
    ];
    let request = Request {
        text: SECRET,
        from: Some("en"),
        to: "pt",
        kind: TextKind::Word,
    };
    let answers = services.iter().map(|service| service.ask(&request));
    answers
        .filter(|answer| match answer {
            Ok(translation) => translation.text == ANSWER,
            Err(refusal) => {
                assert!(!leaks(&format!("{refusal:?}")));
                false
            }
        })
        .count()
}

fn leaks(line: &str) -> bool {
    let line = line.to_lowercase();
    line.contains(SECRET) || line.contains(ANSWER)
}
