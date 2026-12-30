use std::time::Duration;

use readyomu_domain::TranslatorId;
use readyomu_translation::{Request, Translation};
use reqwest::{
    Client, ClientBuilder, RequestBuilder, Response, StatusCode,
    header::{CONTENT_TYPE, HeaderMap, RETRY_AFTER},
    redirect,
};
use tauri::{Url, async_runtime};

/// Longest text sent out, in characters: far beyond a sentence.
pub const MAX_ONLINE_CHARS: usize = 1000;

/// Why an online service did not translate. It never carries the text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// The service does not want the app for now, and may say for how long.
    Blocked {
        wait: Option<Duration>,
    },
    /// No connection, no answer in time or a failure of the service.
    Unavailable,
    /// The answer is not a translation.
    Broken,
    TooLong,
}

/// An online translator, before the rest it takes after a refusal (`Resting`).
pub trait OnlineService: Send + Sync {
    fn id(&self) -> TranslatorId;
    fn version(&self) -> &str;
    fn supports(&self, from: Option<&str>, to: &str) -> bool;
    /// Sends the text out. Not from inside an async task: it waits for the answer.
    fn ask(&self, request: &Request) -> Result<Translation, Refusal>;
}

/// Where a service is and how long to wait for each answer.
pub struct Address {
    client: Client,
    base: String,
}

impl Address {
    /// A redirect is never followed: the text only goes to the service itself.
    /// `patience` is for a whole answer, and for the silence in the middle of any.
    pub fn new(builder: ClientBuilder, base: &str, patience: Duration) -> reqwest::Result<Self> {
        let client = builder
            .redirect(redirect::Policy::none())
            .timeout(patience)
            .read_timeout(patience)
            .build()?;
        Ok(Self {
            client,
            base: base.to_owned(),
        })
    }

    pub(super) fn get(&self, path: &str, query: &[(&str, &str)]) -> RequestBuilder {
        self.client.get(self.url(path, query))
    }

    pub(super) fn post(
        &self,
        path: &str,
        query: &[(&str, &str)],
        form: &[(&str, &str)],
    ) -> RequestBuilder {
        self.client
            .post(self.url(path, query))
            .header(CONTENT_TYPE, "application/x-www-form-urlencoded")
            .body(encode(form))
    }

    fn url(&self, path: &str, query: &[(&str, &str)]) -> String {
        match query {
            [] => format!("{}{path}", self.base),
            query => format!("{}{path}?{}", self.base, encode(query)),
        }
    }
}

/// Fields as they go in an address or in a form.
fn encode(fields: &[(&str, &str)]) -> String {
    let url = Url::parse_with_params("https://localhost", fields);
    url.ok()
        .and_then(|url| url.query().map(str::to_owned))
        .unwrap_or_default()
}

/// A whole answer.
pub(super) struct Received {
    pub headers: HeaderMap,
    pub body: Vec<u8>,
}

/// Sends a request and reads at most `limit` bytes of its answer. The error of the
/// library is dropped here, because it has the address, and the text may be in it.
pub(super) fn send(request: RequestBuilder, limit: usize) -> Result<Received, Refusal> {
    async_runtime::block_on(async {
        let sent = request.send().await;
        let mut response = sent.map_err(|_| Refusal::Unavailable)?;
        check_status(&response)?;
        let size = response.content_length();
        if size.is_some_and(|size| size > limit as u64) {
            return Err(Refusal::Broken);
        }
        let mut body = Vec::new();
        while let Some(bytes) = response.chunk().await.map_err(|_| Refusal::Unavailable)? {
            if body.len() + bytes.len() > limit {
                return Err(Refusal::Broken);
            }
            body.extend_from_slice(&bytes);
        }
        let headers = response.headers().clone();
        Ok(Received { headers, body })
    })
}

/// A redirect leads to a page that asks for a proof of being a person.
fn check_status(response: &Response) -> Result<(), Refusal> {
    match response.status() {
        StatusCode::OK => Ok(()),
        StatusCode::TOO_MANY_REQUESTS | StatusCode::FORBIDDEN => Err(Refusal::Blocked {
            wait: retry_after(response.headers()),
        }),
        status if status.is_redirection() => Err(Refusal::Blocked { wait: None }),
        _ => Err(Refusal::Unavailable),
    }
}

/// Only in seconds; the form with a date is not worth a parser.
fn retry_after(headers: &HeaderMap) -> Option<Duration> {
    let seconds = headers.get(RETRY_AFTER)?.to_str().ok()?.parse().ok()?;
    Some(Duration::from_secs(seconds))
}

/// Refuses, before anything is sent, a text longer than any sentence.
pub(super) fn check_length(text: &str) -> Result<(), Refusal> {
    if text.chars().nth(MAX_ONLINE_CHARS).is_some() {
        return Err(Refusal::TooLong);
    }
    Ok(())
}

/// A translation, unless it is blank.
pub(super) fn translation(text: &str, detected: Option<&str>) -> Result<Translation, Refusal> {
    match text.trim() {
        "" => Err(Refusal::Broken),
        text => Ok(Translation {
            text: text.to_owned(),
            senses: None,
            detected: detected.map(str::to_owned),
            pronunciation: None,
        }),
    }
}
