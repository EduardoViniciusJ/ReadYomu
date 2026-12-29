use std::{path::PathBuf, sync::Arc};

use readyomu_opus_ct2::OpusTranslator;
use readyomu_translation::{TranslationError, Translator};

use super::OfflineSource;
use crate::catalog::{Downloads, Package};

/// The engine that comes with the app and the model of a downloaded package.
pub struct PackagedEngine {
    /// An absolute path.
    pub library: PathBuf,
    pub downloads: Arc<Downloads>,
    pub package: Package,
}

impl OfflineSource for PackagedEngine {
    fn available(&self) -> bool {
        self.library.is_file()
    }

    fn installed(&self) -> bool {
        self.downloads.installed(&self.package.without_dictionary())
    }

    fn load(&self) -> Result<Arc<dyn Translator>, TranslationError> {
        let model = self.downloads.dir(&self.package);
        Ok(Arc::new(OpusTranslator::load(&self.library, &model)?))
    }
}
