//! The app's own requests. Every one of them says it is this app.

use std::{sync::Once, time::Duration};

use reqwest::{Client, ClientBuilder, redirect};

const USER_AGENT: &str = concat!("ReadYomu/", env!("CARGO_PKG_VERSION"));

/// Without a new byte for this long, the connection is given up.
const SILENCE: Duration = Duration::from_secs(30);
const CONNECT: Duration = Duration::from_secs(10);
const MAX_REDIRECTS: usize = 5;

/// Only over `https`, also after a redirect.
pub fn client() -> reqwest::Result<Client> {
    builder().https_only(true).build()
}

/// What `client` has besides the `https` rule, which the local server of the tests lacks.
pub fn builder() -> ClientBuilder {
    static PROVIDER: Once = Once::new();
    PROVIDER.call_once(install_tls);
    Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(CONNECT)
        .read_timeout(SILENCE)
        .redirect(redirect::Policy::limited(MAX_REDIRECTS))
}

#[expect(
    deprecated,
    reason = "it only lacks post-quantum algorithms, and the updater uses the same one"
)]
fn install_tls() {
    // Fails only if one is already installed, such as by the updater: that one serves.
    let _ = rustls::crypto::ring::default_provider().install_default();
}
