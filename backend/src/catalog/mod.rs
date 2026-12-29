//! What the app can download: fixed files, each with its address, size and hash.

mod download;
mod manager;
mod offline;

pub use manager::{Downloads, Progress, Stage};
pub use offline::offline_packages;

/// Files that are only useful together, in a folder of their own.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Package {
    /// Also the name of the folder.
    pub id: &'static str,
    pub files: Vec<PackageFile>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PackageFile {
    pub name: &'static str,
    /// Of a fixed version of the file.
    pub url: String,
    /// In bytes.
    pub size: u64,
    /// In lowercase hexadecimal.
    pub sha256: String,
    pub license: &'static str,
}

impl Package {
    /// In bytes.
    pub fn size(&self) -> u64 {
        self.files.iter().map(|file| file.size).sum()
    }
}

/// Why a package is not in the computer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PackageError {
    /// The server did not answer, refused or stopped halfway.
    Network,
    /// The folder cannot be written.
    Disk,
    /// What arrived is not the file of the catalog.
    Corrupted,
    /// Another download is running.
    Busy,
}

impl PackageError {
    /// Stable code the interface translates. Never rename one.
    pub const fn code(self) -> &'static str {
        match self {
            Self::Network => "package_network",
            Self::Disk => "package_disk",
            Self::Corrupted => "package_corrupted",
            Self::Busy => "package_busy",
        }
    }
}
