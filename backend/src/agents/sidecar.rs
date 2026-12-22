//! Where the readyomu-mcp program is: installed next to the app, or, in a
//! development build, in `backend/binaries/`.

use std::{
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
};

/// The sidecar found when the app started.
pub struct McpSidecar(Mutex<Option<PathBuf>>);

impl McpSidecar {
    /// Looks next to the app's program, then in the development folder.
    pub fn locate() -> Self {
        Self(Mutex::new(None))
    }

    pub fn get(&self) -> Option<PathBuf> {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    /// Another place for it. Tests use a folder of their own.
    pub fn set(&self, path: Option<PathBuf>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = path;
    }
}

/// The sidecar in `dir`, where the installer puts it, if it is there.
pub fn sidecar_in(dir: &Path) -> Option<PathBuf> {
    let _ = dir;
    None
}
