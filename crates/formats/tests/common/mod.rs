//! EPUBs built in memory for the tests, including hostile ones.

#![allow(dead_code)]

use std::io::{Cursor, Write};

use zip::{CompressionMethod, ZipWriter, write::SimpleFileOptions};

pub const CONTAINER: &str = r#"<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>"#;

pub const OPF: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:0000</dc:identifier>
    <dc:title>Dom Casmurro</dc:title>
    <dc:creator>Machado de Assis</dc:creator>
    <dc:language>pt-BR</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="Text/chapter%201.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="Text/ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="img" href="Images/cover.png" media-type="image/png" properties="cover-image"/>
  </manifest>
  <spine>
    <itemref idref="c1"/>
    <itemref idref="c2"/>
  </spine>
</package>"#;

pub const NAV: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>Sumário</title></head>
<body>
  <nav epub:type="toc"><h1>Sumário</h1>
    <ol>
      <li><a href="Text/chapter%201.xhtml">Do <em>título</em></a>
        <ol><li><a href="Text/chapter%201.xhtml#s2">Seção</a></li></ol>
      </li>
      <li><a href="Text/ch2.xhtml">Do livro</a></li>
    </ol>
  </nav>
  <nav epub:type="landmarks"><ol><li><a href="Text/ch2.xhtml">Landmark</a></li></ol></nav>
</body>
</html>"#;

pub const CHAPTER_1: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Head title</title></head><body><h1>Capítulo I</h1><p>Uma noite destas&#8230; &amp; trem.</p></body></html>"#;

pub const CHAPTER_2: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>2</title></head><body><p>Do livro.</p></body></html>"#;

/// Starts like a PNG; the rest does not matter to the reader.
pub const PNG: &[u8] = b"\x89PNG\r\n\x1A\n-not-a-real-image";

/// Files of an EPUB, in zip order. `mimetype` always goes first, stored.
pub struct Epub {
    files: Vec<(String, Vec<u8>)>,
}

impl Epub {
    /// Only `mimetype` and `META-INF/container.xml`.
    pub fn empty() -> Self {
        Self { files: Vec::new() }.file("META-INF/container.xml", CONTAINER)
    }

    /// A good EPUB 3: metadata, cover, nav and two chapters.
    pub fn valid() -> Self {
        Self::empty()
            .file("OEBPS/content.opf", OPF)
            .file("OEBPS/nav.xhtml", NAV)
            .file("OEBPS/Text/chapter 1.xhtml", CHAPTER_1)
            .file("OEBPS/Text/ch2.xhtml", CHAPTER_2)
            .file("OEBPS/Images/cover.png", PNG)
    }

    /// Adds or replaces a file.
    pub fn file(mut self, name: &str, bytes: impl AsRef<[u8]>) -> Self {
        self.files.retain(|(existing, _)| existing != name);
        self.files.push((name.into(), bytes.as_ref().to_vec()));
        self
    }

    pub fn without(mut self, name: &str) -> Self {
        self.files.retain(|(existing, _)| existing != name);
        self
    }

    /// Replaces text inside the package document.
    pub fn opf(self, from: &str, to: &str) -> Self {
        assert!(OPF.contains(from), "{from} is not in the OPF");
        self.file("OEBPS/content.opf", OPF.replace(from, to))
    }

    pub fn bytes(&self) -> Vec<u8> {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        let stored = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
        zip.start_file("mimetype", stored).unwrap();
        zip.write_all(b"application/epub+zip").unwrap();
        let deflated = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .large_file(true);
        for (name, bytes) in &self.files {
            zip.start_file(name.as_str(), deflated).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }
}

/// A chapter whose body is `body`.
pub fn chapter(body: &str) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>{body}</body></html>"#
    )
}
