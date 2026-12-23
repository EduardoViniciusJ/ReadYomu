//! Where the readyomu-mcp program is: installed next to the app, or, in a
//! development build, in `backend/binaries/`.

use std::{
    env,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
};

/// The sidecar found when the app started.
pub struct McpSidecar(Mutex<Option<PathBuf>>);

impl McpSidecar {
    /// Looks next to the app's program, then in the development folder.
    pub fn locate() -> Self {
        let installed = env::current_exe()
            .ok()
            .and_then(|exe| sidecar_in(exe.parent()?));
        Self(Mutex::new(installed.or_else(development)))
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
    let file = dir.join(format!("readyomu-mcp{}", env::consts::EXE_SUFFIX));
    file.is_file().then_some(file)
}

/// Built by `backend/binaries/build-sidecar.sh`, named for the target.
#[cfg(debug_assertions)]
fn development() -> Option<PathBuf> {
    let name = format!(
        "readyomu-mcp-{}{}",
        env!("TAURI_ENV_TARGET_TRIPLE"),
        env::consts::EXE_SUFFIX
    );
    let file = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("binaries")
        .join(name);
    file.is_file().then_some(file)
}

#[cfg(not(debug_assertions))]
fn development() -> Option<PathBuf> {
    None
}
