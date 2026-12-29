//! One file of the catalog, from its address to its place.

use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
};

use reqwest::{Client, StatusCode};
use sha2::{Digest, Sha256};

use super::{PackageError, PackageFile};

/// Ends the name of a file that is still arriving.
const PART: &str = ".part";

/// Downloads `file` into `dir`, which exists. Only the exact file gets its name; in any
/// other case, also when this future is dropped, nothing stays.
pub async fn fetch_file(
    client: &Client,
    file: &PackageFile,
    dir: &Path,
    mut on_bytes: impl FnMut(u64),
) -> Result<(), PackageError> {
    let request = client.get(&file.url).send().await;
    let mut response = request.map_err(|_| PackageError::Network)?;
    if response.status() != StatusCode::OK {
        return Err(PackageError::Network);
    }
    if response
        .content_length()
        .is_some_and(|size| size != file.size)
    {
        return Err(PackageError::Corrupted);
    }
    let mut arriving = Arriving::create(file, dir, |path| File::create(path))?;
    while let Some(bytes) = response.chunk().await.map_err(|_| PackageError::Network)? {
        arriving.write(&bytes)?;
        on_bytes(bytes.len() as u64);
    }
    arriving.place()
}

/// Whether the exact file is already in `dir`. Reads it whole.
pub fn is_there(file: &PackageFile, dir: &Path) -> bool {
    has_size(file, dir) && hash_of(&dir.join(file.name)).is_ok_and(|hash| hash == file.sha256)
}

/// Whether a file with the right name and size is in `dir`.
pub fn has_size(file: &PackageFile, dir: &Path) -> bool {
    fs::metadata(dir.join(file.name)).is_ok_and(|found| found.is_file() && found.len() == file.size)
}

/// The end of the name of a folder being deleted.
pub const REMOVED: &str = ".removed";

/// Deletes what an app closed halfway left in the folders of `root`.
pub fn sweep(root: &Path) {
    for folder in fs::read_dir(root).into_iter().flatten().flatten() {
        if folder.file_name().to_string_lossy().ends_with(REMOVED) {
            let _ = fs::remove_dir_all(folder.path());
            continue;
        }
        for file in fs::read_dir(folder.path()).into_iter().flatten().flatten() {
            if file.file_name().to_string_lossy().ends_with(PART) {
                let _ = fs::remove_file(file.path());
            }
        }
    }
}

/// Where the bytes go. On the disk, `finish` makes sure they are really there.
trait Output: Write {
    fn finish(&mut self) -> io::Result<()>;
}

impl Output for File {
    fn finish(&mut self) -> io::Result<()> {
        self.sync_all()
    }
}

/// A file arriving under another name. It is deleted unless it gets to its place.
struct Arriving<'a, O: Output> {
    file: &'a PackageFile,
    part: PathBuf,
    place: PathBuf,
    /// Empty once closed: an open file cannot be renamed or deleted on Windows.
    output: Option<O>,
    hash: Sha256,
    done: u64,
}

impl<'a, O: Output> Arriving<'a, O> {
    fn create(
        file: &'a PackageFile,
        dir: &Path,
        open: impl FnOnce(&Path) -> io::Result<O>,
    ) -> Result<Self, PackageError> {
        let part = dir.join(format!("{}{PART}", file.name));
        let output = open(&part).map_err(|_| PackageError::Disk)?;
        Ok(Self {
            file,
            part,
            place: dir.join(file.name),
            output: Some(output),
            hash: Sha256::new(),
            done: 0,
        })
    }

    fn write(&mut self, bytes: &[u8]) -> Result<(), PackageError> {
        self.done += bytes.len() as u64;
        if self.done > self.file.size {
            return Err(PackageError::Corrupted);
        }
        self.hash.update(bytes);
        let output = self.output.as_mut().ok_or(PackageError::Disk)?;
        output.write_all(bytes).map_err(|_| PackageError::Disk)
    }

    fn place(mut self) -> Result<(), PackageError> {
        let hash = hex(&self.hash.finalize_reset());
        if self.done != self.file.size || hash != self.file.sha256 {
            return Err(PackageError::Corrupted);
        }
        let mut output = self.output.take().ok_or(PackageError::Disk)?;
        let written = output.finish();
        drop(output);
        written
            .and_then(|()| fs::rename(&self.part, &self.place))
            .map_err(|_| PackageError::Disk)
    }
}

impl<O: Output> Drop for Arriving<'_, O> {
    fn drop(&mut self) {
        drop(self.output.take());
        // Already gone when the file got to its place.
        let _ = fs::remove_file(&self.part);
    }
}

fn hash_of(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 64 * 1024];
    loop {
        match file.read(&mut buffer)? {
            0 => return Ok(hex(&hash.finalize())),
            read => hash.update(&buffer[..read]),
        }
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[cfg(test)]
#[path = "download_tests.rs"]
mod tests;
