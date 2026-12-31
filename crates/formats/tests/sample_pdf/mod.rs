//! Small PDFs written by hand for the tests: text, scanned pages, outlines,
//! a password and broken files. Nothing is stored in the repository.

#![allow(dead_code)]

use std::path::PathBuf;

/// Where `backend/pdfium/fetch.sh` puts the PDFium library.
pub fn pdfium_dir() -> PathBuf {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let workspace = dir.ancestors().find(|dir| dir.join("Cargo.lock").exists());
    let dir = workspace.expect("workspace root").join("target/pdfium");
    let names = ["pdfium.dll", "libpdfium.so", "libpdfium.dylib"];
    assert!(
        names.iter().any(|name| dir.join(name).exists()),
        "PDFium is missing in {}: run backend/pdfium/fetch.sh",
        dir.display()
    );
    dir
}

pub enum Page {
    /// Lines of text in Helvetica, in Windows-1252 (as Rust text, Latin only).
    Text(Vec<&'static str>),
    /// Only a picture: what a scanner gives.
    Scanned,
    Blank,
}

#[derive(Default)]
pub struct Pdf {
    pub pages: Vec<Page>,
    pub title: Option<&'static str>,
    pub author: Option<&'static str>,
    /// `(depth, title, page)` in reading order.
    pub outlines: Vec<(u32, &'static str, usize)>,
    /// Asks for a password that is not empty.
    pub password: bool,
    /// Width and height of every page, in points. US Letter without it.
    pub size: Option<(&'static str, &'static str)>,
    /// What the scanned pages show: width, height and a byte of gray per pixel. A
    /// checkerboard without it.
    pub picture: Option<(u32, u32, Vec<u8>)>,
}

impl Pdf {
    /// Two pages of text, title, author and a two-level table of contents.
    pub fn with_text() -> Self {
        Self {
            pages: vec![
                Page::Text(vec!["Capítulo I", "Uma noite destas, vindo da cidade."]),
                Page::Text(vec!["Capítulo II", "Do livro."]),
            ],
            title: Some("Dom Casmurro"),
            author: Some("Machado de Assis"),
            outlines: vec![(0, "Capítulo I", 0), (1, "Seção", 0), (0, "Capítulo II", 1)],
            ..Self::default()
        }
    }

    pub fn pages(pages: Vec<Page>) -> Self {
        Self {
            pages,
            ..Self::default()
        }
    }

    pub fn bytes(&self) -> Vec<u8> {
        Writer::default().document(self)
    }
}

/// Objects are numbered: 1 catalog, 2 pages, 3 font, 4 image, 5 info, 6 encrypt,
/// 7 outlines root, then two per page (page, content), then the outline items.
const CATALOG: usize = 1;
const PAGES: usize = 2;
const FONT: usize = 3;
const IMAGE: usize = 4;
const INFO: usize = 5;
const ENCRYPT: usize = 6;
const OUTLINES: usize = 7;
const FIRST_PAGE: usize = 8;

#[derive(Default)]
struct Writer {
    out: Vec<u8>,
    offsets: Vec<(usize, usize)>,
}

impl Writer {
    fn document(mut self, pdf: &Pdf) -> Vec<u8> {
        self.out.extend_from_slice(b"%PDF-1.7\n%\xE2\xE3\xCF\xD3\n");
        let page_ids: Vec<usize> = (0..pdf.pages.len()).map(|i| FIRST_PAGE + 2 * i).collect();
        let outline_ids: Vec<usize> = (0..pdf.outlines.len())
            .map(|i| FIRST_PAGE + 2 * pdf.pages.len() + i)
            .collect();
        let outlines = if pdf.outlines.is_empty() {
            String::new()
        } else {
            format!(" /Outlines {OUTLINES} 0 R")
        };
        self.object(
            CATALOG,
            &format!("<< /Type /Catalog /Pages {PAGES} 0 R{outlines} >>"),
        );
        let kids: Vec<String> = page_ids.iter().map(|id| format!("{id} 0 R")).collect();
        let pages = format!(
            "<< /Type /Pages /Kids [{}] /Count {} >>",
            kids.join(" "),
            kids.len()
        );
        self.object(PAGES, &pages);
        self.object(
            FONT,
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        );
        self.image(pdf);
        self.info(pdf);
        if pdf.password {
            // Revision 2 with an /O and /U that no empty password matches.
            let filler = "<".to_owned() + &"AB".repeat(32) + ">";
            let encrypt = format!(
                "<< /Filter /Standard /V 1 /R 2 /Length 40 /P -4 /O {filler} /U {filler} >>"
            );
            self.object(ENCRYPT, &encrypt);
        }
        for (page, id) in pdf.pages.iter().zip(&page_ids) {
            self.page(*id, page, pdf.size.unwrap_or(("612", "792")));
        }
        self.outlines(pdf, &page_ids, &outline_ids);
        self.trailer(pdf, FIRST_PAGE + 2 * pdf.pages.len() + pdf.outlines.len())
    }

    fn object(&mut self, id: usize, body: &str) {
        self.object_bytes(id, body.as_bytes());
    }

    fn object_bytes(&mut self, id: usize, body: &[u8]) {
        self.offsets.push((id, self.out.len()));
        self.out
            .extend_from_slice(format!("{id} 0 obj\n").as_bytes());
        self.out.extend_from_slice(body);
        self.out.extend_from_slice(b"\nendobj\n");
    }

    fn stream(&mut self, id: usize, dictionary: &str, data: &[u8]) {
        let mut body = format!("<< {dictionary} /Length {} >>\nstream\n", data.len()).into_bytes();
        body.extend_from_slice(data);
        body.extend_from_slice(b"\nendstream");
        self.object_bytes(id, &body);
    }

    /// The picture of the test or an 8x8 gray checkerboard.
    fn image(&mut self, pdf: &Pdf) {
        if let Some((width, height, pixels)) = &pdf.picture {
            let dictionary = format!(
                "/Type /XObject /Subtype /Image /Width {width} /Height {height} \
                 /ColorSpace /DeviceGray /BitsPerComponent 8"
            );
            return self.stream(IMAGE, &dictionary, pixels);
        }
        let pixels: Vec<u8> = (0..64)
            .map(|i| if (i / 8 + i % 8) % 2 == 0 { 0 } else { 255 })
            .collect();
        let dictionary = "/Type /XObject /Subtype /Image /Width 8 /Height 8 \
                          /ColorSpace /DeviceGray /BitsPerComponent 8";
        self.stream(IMAGE, dictionary, &pixels);
    }

    fn info(&mut self, pdf: &Pdf) {
        let mut info = String::from("<< /Producer (readyomu tests)");
        if let Some(title) = pdf.title {
            info += &format!(" /Title {}", text_string(title));
        }
        if let Some(author) = pdf.author {
            info += &format!(" /Author {}", text_string(author));
        }
        self.object(INFO, &(info + " >>"));
    }

    fn page(&mut self, id: usize, page: &Page, (width, height): (&str, &str)) {
        let resources = format!("<< /Font << /F1 {FONT} 0 R >> /XObject << /Im1 {IMAGE} 0 R >> >>");
        self.object(
            id,
            &format!(
                "<< /Type /Page /Parent {PAGES} 0 R /MediaBox [0 0 {width} {height}] \
                 /Resources {resources} /Contents {} 0 R >>",
                id + 1
            ),
        );
        let content = match page {
            Page::Text(lines) => text_content(lines),
            Page::Scanned => format!("q {width} 0 0 {height} 0 0 cm /Im1 Do Q").into_bytes(),
            Page::Blank => Vec::new(),
        };
        self.stream(id + 1, "", &content);
    }

    /// Items of one level are siblings; an item one level deeper is a child.
    fn outlines(&mut self, pdf: &Pdf, pages: &[usize], ids: &[usize]) {
        let items = &pdf.outlines;
        if items.is_empty() {
            return;
        }
        let parent = |i: usize| {
            (0..i)
                .rev()
                .find(|&j| items[j].0 < items[i].0)
                .map_or(OUTLINES, |j| ids[j])
        };
        let sibling = |i: usize, step: isize| {
            let mut j = i as isize + step;
            while j >= 0 && (j as usize) < items.len() {
                let depth = items[j as usize].0;
                if depth < items[i].0 {
                    return None;
                }
                if depth == items[i].0 {
                    return Some(ids[j as usize]);
                }
                j += step;
            }
            None
        };
        let children = |owner: Option<usize>| -> Vec<usize> {
            let depth = owner.map_or(0, |i| items[i].0 + 1);
            let start = owner.map_or(0, |i| i + 1);
            let mut found = Vec::new();
            for j in start..items.len() {
                if items[j].0 < depth {
                    break;
                }
                if items[j].0 == depth {
                    found.push(ids[j]);
                }
            }
            found
        };
        let top = children(None);
        self.object(
            OUTLINES,
            &format!(
                "<< /Type /Outlines /First {} 0 R /Last {} 0 R /Count {} >>",
                top[0],
                top[top.len() - 1],
                top.len()
            ),
        );
        for (i, (_, title, page)) in items.iter().enumerate() {
            let mut item = format!(
                "<< /Title {} /Parent {} 0 R /Dest [{} 0 R /Fit]",
                text_string(title),
                parent(i),
                pages[*page]
            );
            if let Some(prev) = sibling(i, -1) {
                item += &format!(" /Prev {prev} 0 R");
            }
            if let Some(next) = sibling(i, 1) {
                item += &format!(" /Next {next} 0 R");
            }
            let kids = children(Some(i));
            if let (Some(first), Some(last)) = (kids.first(), kids.last()) {
                item += &format!(" /First {first} 0 R /Last {last} 0 R /Count {}", kids.len());
            }
            self.object(ids[i], &(item + " >>"));
        }
    }

    fn trailer(mut self, pdf: &Pdf, size: usize) -> Vec<u8> {
        let xref = self.out.len();
        self.offsets.sort();
        let mut table = format!("xref\n0 {size}\n0000000000 65535 f \n");
        let mut next = 1;
        for (id, offset) in &self.offsets {
            while next < *id {
                table += "0000000000 65535 f \n";
                next += 1;
            }
            table += &format!("{offset:010} 00000 n \n");
            next += 1;
        }
        let encrypt = if pdf.password {
            format!(
                " /Encrypt {ENCRYPT} 0 R /ID [<0123456789ABCDEF0123456789ABCDEF> <0123456789ABCDEF0123456789ABCDEF>]"
            )
        } else {
            String::new()
        };
        table += &format!(
            "trailer\n<< /Size {size} /Root {CATALOG} 0 R /Info {INFO} 0 R{encrypt} >>\nstartxref\n{xref}\n%%EOF\n"
        );
        self.out.extend_from_slice(table.as_bytes());
        self.out
    }
}

fn text_content(lines: &[&str]) -> Vec<u8> {
    let mut content = b"BT /F1 12 Tf 14 TL 72 720 Td".to_vec();
    for line in lines {
        content.extend_from_slice(b" (");
        for ch in line.chars() {
            let byte = u8::try_from(u32::from(ch)).expect("Latin-1 text");
            if matches!(byte, b'(' | b')' | b'\\') {
                content.push(b'\\');
            }
            content.push(byte);
        }
        content.extend_from_slice(b") Tj T*");
    }
    content.extend_from_slice(b" ET");
    content
}

/// UTF-16BE with a byte order mark, as hex: any text, no escaping.
fn text_string(text: &str) -> String {
    let mut hex = String::from("<FEFF");
    for unit in text.encode_utf16() {
        hex += &format!("{unit:04X}");
    }
    hex + ">"
}
