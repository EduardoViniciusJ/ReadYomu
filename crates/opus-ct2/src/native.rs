//! The C interface in `native/opus-ct2/opus_ct2.h`. All the `unsafe` code of the app is here.

use std::{
    ffi::{CStr, CString, c_char},
    path::Path,
    ptr,
    thread::available_parallelism,
};

use libloading::Library;
use readyomu_translation::TranslationError;

const OK: i32 = 0;

/// More threads than this gave no gain when measured.
const MAX_THREADS: usize = 8;

#[repr(C)]
struct Handle {
    _opaque: [u8; 0],
}

type Create = unsafe extern "C" fn(*const c_char, i32, *mut *mut Handle) -> i32;
type Destroy = unsafe extern "C" fn(*mut Handle);
type Translate =
    unsafe extern "C" fn(*const Handle, *const c_char, *const c_char, *mut *mut c_char) -> i32;
type ResultDestroy = unsafe extern "C" fn(*mut c_char);

/// The library's functions. They stay valid forever, because the library is never unloaded.
struct Functions {
    create: Create,
    destroy: Destroy,
    translate: Translate,
    result_destroy: ResultDestroy,
}

/// A loaded translation model.
pub struct Model {
    functions: Functions,
    handle: *mut Handle,
}

// SAFETY: the handle has no ties to the thread that created it.
unsafe impl Send for Model {}
// SAFETY: opus_ct2_translate, the only call through `&self`, is safe to make from several
// threads at once: the tokenizers are only read and CTranslate2 queues the jobs.
unsafe impl Sync for Model {}

impl Model {
    pub fn load(library: &Path, model_dir: &Path) -> Result<Self, TranslationError> {
        let functions = load_functions(library)?;
        let model_dir = c_string(model_dir.to_str().ok_or(TranslationError::EngineFailed)?)?;
        let mut handle = ptr::null_mut();
        // SAFETY: `model_dir` is NUL-terminated and, like `handle`, outlives the call.
        let status = unsafe { (functions.create)(model_dir.as_ptr(), threads(), &mut handle) };
        if status != OK || handle.is_null() {
            return Err(TranslationError::EngineFailed);
        }
        Ok(Self { functions, handle })
    }

    /// Translates one sentence.
    pub fn translate(&self, text: &str, target_token: &str) -> Result<String, TranslationError> {
        let text = c_string(text)?;
        let token = c_string(target_token)?;
        let mut result = ptr::null_mut();
        // SAFETY: the handle lives until `drop`; both strings are NUL-terminated and, like
        // `result`, outlive the call.
        let status = unsafe {
            (self.functions.translate)(self.handle, text.as_ptr(), token.as_ptr(), &mut result)
        };
        if status != OK || result.is_null() {
            return Err(TranslationError::EngineFailed);
        }
        // SAFETY: on success, `result` is a NUL-terminated string that only we hold.
        let translated = unsafe { CStr::from_ptr(result) }
            .to_str()
            .map(str::to_owned);
        // SAFETY: the library allocated `result`, and it is copied and released only once.
        unsafe { (self.functions.result_destroy)(result) };
        translated.map_err(|_| TranslationError::EngineFailed)
    }
}

impl Drop for Model {
    fn drop(&mut self) {
        // SAFETY: `load` created the handle and nothing uses it after this.
        unsafe { (self.functions.destroy)(self.handle) };
    }
}

fn load_functions(path: &Path) -> Result<Functions, TranslationError> {
    let library = open(path)?;
    // SAFETY: the types match opus_ct2.h. The pointers never dangle, because the library is
    // leaked: unloading C++ code that has started threads is not worth the risk.
    unsafe {
        Ok(Functions {
            create: symbol(library, "opus_ct2_create")?,
            destroy: symbol(library, "opus_ct2_destroy")?,
            translate: symbol(library, "opus_ct2_translate")?,
            result_destroy: symbol(library, "opus_ct2_result_destroy")?,
        })
    }
}

/// Opens the library and keeps it loaded until the app exits.
fn open(path: &Path) -> Result<&'static Library, TranslationError> {
    // The system would search its own folders for a relative path and could load another file.
    if !path.is_absolute() {
        return Err(TranslationError::EngineFailed);
    }
    // SAFETY: loading runs the library's initializers. The caller gives the path of our own
    // library, whose initializers have no requirements.
    let library = unsafe { Library::new(path) }.map_err(|_| TranslationError::EngineFailed)?;
    Ok(Box::leak(Box::new(library)))
}

/// # Safety
/// `T` must be the type of the function called `name`.
unsafe fn symbol<T: Copy>(library: &'static Library, name: &str) -> Result<T, TranslationError> {
    // SAFETY: the caller guarantees the type.
    unsafe { library.get::<T>(name) }
        .map(|symbol| *symbol)
        .map_err(|_| TranslationError::EngineFailed)
}

/// Half of the processors, so the rest of the app stays responsive.
fn threads() -> i32 {
    let processors = available_parallelism().map_or(1, usize::from);
    (processors / 2).clamp(1, MAX_THREADS) as i32
}

/// Fails if the text has a NUL, which would cut it short.
fn c_string(text: &str) -> Result<CString, TranslationError> {
    CString::new(text).map_err(|_| TranslationError::EngineFailed)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FAILED: Option<TranslationError> = Some(TranslationError::EngineFailed);

    #[test]
    fn text_becomes_a_c_string() {
        assert_eq!(c_string("olá").unwrap().as_bytes(), "olá".as_bytes());
    }

    #[test]
    fn text_with_a_nul_is_refused() {
        assert_eq!(c_string("a\0b").err(), FAILED);
    }

    #[test]
    fn a_missing_library_is_an_error() {
        let missing = std::env::temp_dir().join("readyomu-no-such-library");
        assert_eq!(Model::load(&missing, &missing).err(), FAILED);
    }

    #[test]
    fn a_file_that_is_not_a_library_is_an_error() {
        let manifest = Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml");
        assert_eq!(Model::load(&manifest, &manifest).err(), FAILED);
    }

    #[test]
    fn a_relative_library_path_is_refused_before_the_system_searches_for_it() {
        // This name would load from the system folders on each platform.
        let system = if cfg!(windows) {
            "kernel32.dll"
        } else if cfg!(target_os = "macos") {
            "libSystem.dylib"
        } else {
            "libc.so.6"
        };
        let error = open(Path::new(system)).err();
        assert_eq!(error, FAILED);
    }
}
