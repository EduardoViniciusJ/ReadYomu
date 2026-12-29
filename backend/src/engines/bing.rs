use std::{
    sync::{
        Mutex, MutexGuard, PoisonError,
        atomic::{AtomicU64, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};

use readyomu_domain::TranslatorId;
use readyomu_translation::{Request, Translation};
use reqwest::header::{COOKIE, HeaderMap, SET_COOKIE};
use serde_json::Value;

use super::{
    Address, OnlineService, Refusal, languages,
    online::{Received, check_length, send, translation},
};

/// The public page, which has the temporary code each translation needs.
const PAGE: &str = "/translator";
const PATH: &str = "/ttranslatev3";

/// In bytes. The page had 610 KB when measured.
const MAX_PAGE: usize = 4 * 1024 * 1024;
const MAX_ANSWER: usize = 256 * 1024;

/// For the whole page, while it keeps coming: enough at 0.5 Mbit/s. In silence, it is
/// given up as soon as any other answer.
const PAGE_PATIENCE: Duration = Duration::from_secs(10);

/// The code is renewed after this long, even if the page promises more.
const MAX_VALIDITY: Duration = Duration::from_secs(60 * 60);

pub struct BingTranslator {
    address: Address,
    /// What the last attempt got: a code or the refusal.
    last: Mutex<Option<Result<Code, Refusal>>>,
    /// How many attempts ended. Changes only with `last` locked.
    attempts: AtomicU64,
}

/// The temporary code of the public page and what goes with it.
#[derive(Clone)]
struct Code {
    ig: String,
    iid: String,
    key: String,
    token: String,
    cookies: String,
    until: Instant,
}

impl BingTranslator {
    pub fn new(address: Address) -> Self {
        Self {
            address,
            last: Mutex::new(None),
            attempts: AtomicU64::new(0),
        }
    }

    /// The code in use, or a new one if it expired. Who arrived before an attempt ended
    /// gets what it got, good or bad, instead of asking for the page again.
    fn code(&self, arrived: u64) -> Result<Code, Refusal> {
        let mut last = self.last();
        let ended_meanwhile = self.attempts.load(SeqCst) != arrived;
        match &*last {
            Some(result) if ended_meanwhile => return result.clone(),
            Some(Ok(code)) if Instant::now() < code.until => return Ok(code.clone()),
            _ => {}
        }
        let page = self.address.get(PAGE, &[]).timeout(PAGE_PATIENCE);
        let code = send(page, MAX_PAGE).and_then(|page| read_code(&page).ok_or(Refusal::Broken));
        self.end(&mut last, code.clone());
        code
    }

    /// Keeps the result of an attempt.
    fn end(&self, last: &mut Option<Result<Code, Refusal>>, result: Result<Code, Refusal>) {
        *last = Some(result);
        self.attempts.fetch_add(1, SeqCst);
    }

    /// What is inside stays valid even if a thread panicked while holding it.
    fn last(&self) -> MutexGuard<'_, Option<Result<Code, Refusal>>> {
        self.last.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn ask_with(&self, code: &Code, request: &Request) -> Result<Translation, Refusal> {
        let query = [("isVertical", "1"), ("IG", &code.ig), ("IID", &code.iid)];
        let form = [
            ("fromLang", request.from.map_or("auto-detect", name)),
            ("to", name(request.to)),
            ("text", request.text),
            ("token", &code.token),
            ("key", &code.key),
        ];
        let post = self.address.post(PATH, &query, &form);
        let answer = send(post.header(COOKIE, &code.cookies), MAX_ANSWER)?;
        read(&answer.body)
    }
}

impl OnlineService for BingTranslator {
    fn id(&self) -> TranslatorId {
        TranslatorId::Bing
    }

    fn version(&self) -> &str {
        "1"
    }

    fn supports(&self, from: Option<&str>, to: &str) -> bool {
        languages::supports(from, to)
    }

    fn ask(&self, request: &Request) -> Result<Translation, Refusal> {
        check_length(request.text)?;
        let code = self.code(self.attempts.load(SeqCst))?;
        let answer = self.ask_with(&code, request);
        if let Err(refusal) = answer {
            // The code goes away with it.
            self.end(&mut self.last(), Err(refusal));
        }
        answer
    }
}

/// The name this service gives a language.
fn name(tag: &str) -> &str {
    match languages::known(tag) {
        Some("zh-CN") => "zh-Hans",
        Some("zh-TW") => "zh-Hant",
        Some(known) => known,
        None => tag,
    }
}

/// The opposite of `name`.
fn tag(name: &str) -> &str {
    match name {
        "zh-Hans" => "zh-CN",
        "zh-Hant" => "zh-TW",
        name => name,
    }
}

fn read_code(page: &Received) -> Option<Code> {
    let html = std::str::from_utf8(&page.body).ok()?;
    let list = between(html, "params_AbusePreventionHelper = ", "]")?;
    // A number, a text and for how many milliseconds they are good.
    let (key, token, valid): (u64, String, u64) = serde_json::from_str(&format!("{list}]")).ok()?;
    Some(Code {
        ig: between(html, "IG:\"", "\"")?.to_owned(),
        iid: between(html, "data-iid=\"", "\"")?.to_owned(),
        key: key.to_string(),
        token,
        cookies: cookies(&page.headers),
        until: Instant::now() + Duration::from_millis(valid).min(MAX_VALIDITY),
    })
}

/// The cookies of the page, without their rules: they only go back to the same service.
fn cookies(headers: &HeaderMap) -> String {
    let cookies = headers.get_all(SET_COOKIE).iter();
    let pairs: Vec<&str> = cookies
        .filter_map(|cookie| cookie.to_str().ok()?.split(';').next())
        .collect();
    pairs.join("; ")
}

fn between<'a>(text: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let (_, rest) = text.split_once(start)?;
    rest.split_once(end).map(|(found, _)| found)
}

/// A list with one item per text sent. A refusal is an object instead.
fn read(body: &[u8]) -> Result<Translation, Refusal> {
    let answer: Value = serde_json::from_slice(body).map_err(|_| Refusal::Broken)?;
    let status = answer["statusCode"].as_u64();
    if answer["ShowCaptcha"] == true || matches!(status, Some(403 | 429)) {
        return Err(Refusal::Blocked { wait: None });
    }
    let text = answer[0]["translations"][0]["text"].as_str();
    let detected = answer[0]["detectedLanguage"]["language"].as_str();
    translation(text.ok_or(Refusal::Broken)?, detected.map(tag))
}
