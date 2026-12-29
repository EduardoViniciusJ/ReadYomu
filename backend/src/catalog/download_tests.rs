use super::*;

/// Writes to the disk until it is full.
struct SmallDisk {
    file: File,
    left: usize,
    /// Full only when the bytes are really put on the disk.
    late: bool,
}

impl Write for SmallDisk {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if self.left == 0 && !self.late {
            return Err(io::ErrorKind::StorageFull.into());
        }
        let fits = if self.late {
            bytes.len()
        } else {
            bytes.len().min(self.left)
        };
        self.left = self.left.saturating_sub(fits);
        self.file.write(&bytes[..fits])
    }

    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

impl Output for SmallDisk {
    fn finish(&mut self) -> io::Result<()> {
        Err(io::ErrorKind::StorageFull.into())
    }
}

const CONTENT: &[u8] = &[3; 1000];

fn package_file() -> PackageFile {
    PackageFile {
        name: "model.bin",
        url: String::new(),
        size: CONTENT.len() as u64,
        sha256: hex(&Sha256::digest(CONTENT)),
        license: "CC-BY-4.0",
    }
}

/// An empty folder, never the user's.
fn folder(test: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("readyomu-download-{test}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn small_disk(path: &Path, left: usize, late: bool) -> io::Result<SmallDisk> {
    let file = File::create(path)?;
    Ok(SmallDisk { file, left, late })
}

#[test]
fn a_disk_that_fills_up_halfway_keeps_no_piece() {
    let dir = folder("full");
    let file = package_file();
    let mut arriving = Arriving::create(&file, &dir, |path| small_disk(path, 600, false)).unwrap();

    assert_eq!(arriving.write(&CONTENT[..500]), Ok(()));
    assert!(dir.join("model.bin.part").exists());
    assert_eq!(arriving.write(&CONTENT[500..]), Err(PackageError::Disk));
    drop(arriving);

    assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_disk_that_tells_it_is_full_only_at_the_end_keeps_no_piece() {
    let dir = folder("full_late");
    let file = package_file();
    let mut arriving = Arriving::create(&file, &dir, |path| small_disk(path, 0, true)).unwrap();

    assert_eq!(arriving.write(CONTENT), Ok(()));
    assert_eq!(arriving.place(), Err(PackageError::Disk));

    assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
    fs::remove_dir_all(&dir).unwrap();
}
