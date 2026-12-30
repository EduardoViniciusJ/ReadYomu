//! The translation of the app: who translates and the package of the offline one.

use std::{
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use readyomu_opus_ct2::library_file_name;
use readyomu_translation::{Translator, Translators};
use reqwest::Client;
use tauri::{AppHandle, Manager, Runtime};

use crate::{
    catalog::{Downloads, Package, offline_packages},
    engines::{OfflineTranslator, PackagedEngine, online_translators},
    net,
};

/// The folder of the downloaded packages, in the data folder.
pub(crate) const PACKAGES: &str = "offline";

/// How long the offline engine stays in memory without being used.
const IDLE: Duration = Duration::from_secs(10 * 60);

pub struct Translation {
    pub(crate) translators: Translators,
    pub(crate) offline: OfflineTranslator,
    pub(crate) downloads: Arc<Downloads>,
    pub(crate) packages: Vec<Package>,
}

impl Translation {
    /// `offline` is the same one that is in the list of translators.
    pub fn new(
        translators: Translators,
        offline: OfflineTranslator,
        downloads: Arc<Downloads>,
        packages: Vec<Package>,
    ) -> Self {
        Self {
            translators,
            offline,
            downloads,
            packages,
        }
    }

    /// The real ones. Nothing is loaded, downloaded or asked here.
    pub(crate) fn start<R: Runtime>(app: &AppHandle<R>, data_dir: &Path) -> Self {
        let resources = app.path().resource_dir().unwrap_or_default();
        Self::assemble(
            opus_ct2_library(&resources),
            data_dir,
            net::client(),
            online_translators(),
        )
    }

    /// The app always opens: without what needs the internet if it cannot be prepared,
    /// but with the translator on this computer.
    pub fn assemble(
        library: PathBuf,
        data_dir: &Path,
        client: reqwest::Result<Client>,
        online: reqwest::Result<Vec<Box<dyn Translator>>>,
    ) -> Self {
        let downloads = Arc::new(Downloads::new(client.ok(), &data_dir.join(PACKAGES)));
        let packages = offline_packages();
        let engine = PackagedEngine {
            library,
            downloads: downloads.clone(),
            package: packages[0].clone(),
        };
        let offline = OfflineTranslator::new(engine, IDLE);
        let mut engines: Vec<Box<dyn Translator>> = vec![Box::new(offline.clone())];
        engines.extend(online.unwrap_or_default());
        Self::new(Translators::new(engines), offline, downloads, packages)
    }
}

/// The native library ships with the app as a Tauri resource, like PDFium. Where it is
/// not there, the app says that the offline translator is not available.
pub fn opus_ct2_library(resource_dir: &Path) -> PathBuf {
    resource_dir.join("opus-ct2").join(library_file_name())
}
