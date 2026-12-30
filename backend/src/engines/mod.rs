//! The translators of the app, behind the contract of `readyomu-translation`.

mod bing;
mod google;
mod google_senses;
mod languages;
mod offline;
mod online;
mod packaged;
mod resting;

pub use bing::BingTranslator;
pub use google::GoogleTranslator;
pub use offline::{OfflineSource, OfflineTranslator};
pub use online::{Address, MAX_ONLINE_CHARS, OnlineService, Refusal};
pub use packaged::PackagedEngine;
pub use resting::Resting;

use std::time::{Duration, Instant};

use readyomu_domain::TranslatorId;
use readyomu_translation::Translator;

use crate::net;

const GOOGLE: &str = "https://translate.googleapis.com";
const BING: &str = "https://www.bing.com";

/// For each answer of an online service: the slowest measured took 1.4 s. The page of
/// Bing, much bigger, has more time while it keeps coming.
const PATIENCE: Duration = Duration::from_secs(4);

/// The online translators, which ask nobody until they are used.
pub fn online_translators() -> reqwest::Result<Vec<Box<dyn Translator>>> {
    let address = |base| Address::new(net::builder().https_only(true), base, PATIENCE);
    let google = GoogleTranslator::new(address(GOOGLE)?);
    let bing = BingTranslator::new(address(BING)?);
    Ok(vec![
        Box::new(Resting::new(google, Instant::now)),
        Box::new(Resting::new(bing, Instant::now)),
    ])
}

/// The languages to offer in the choice of each translator.
pub struct Languages {
    pub from: Vec<&'static str>,
    pub to: Vec<&'static str>,
    /// Whether it finds out the language of the text by itself.
    pub detects: bool,
}

pub fn languages_of(translator: TranslatorId) -> Languages {
    match translator {
        TranslatorId::Offline => Languages {
            from: vec!["en"],
            to: vec!["pt-BR", "pt-PT"],
            detects: false,
        },
        TranslatorId::Google | TranslatorId::Bing => Languages {
            from: languages::sources(),
            to: languages::targets(),
            detects: true,
        },
    }
}
