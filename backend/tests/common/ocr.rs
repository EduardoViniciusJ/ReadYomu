//! An engine whose answers the tests decide, and pages that only have a number.

use std::{
    path::Path,
    sync::{
        Arc, Mutex,
        mpsc::{Receiver, Sender, channel},
    },
    time::Duration,
};

use readyomu_domain::{
    FormatError, GrayImage, OcrEngine, OcrError, OcrReading, OcrWord, ScanFile, ScanPages, Scans,
};
use readyomu_lib::ocr::Ocr;
use tauri::{Manager, test::mock_builder};

use super::TestApp;

/// What each page says, as an engine of `language` reads it. Real sentences: the app
/// finds out the language from them.
pub fn sentence(page: u32, language: &str) -> String {
    let number = ["zero", "um", "dois", "três", "quatro", "cinco"][page as usize];
    match language {
        "en-US" => format!(
            "This is what the page called {number} says when somebody reads the whole of it \
             in English and then goes on to the other pages of this book"
        ),
        _ => format!(
            "Isto é o que diz a página chamada {number} quando alguém lê tudo em português \
             e depois continua para as outras páginas deste livro que não têm texto"
        ),
    }
}

/// A page on its way: says it began and waits to be let go.
type Gate = (Sender<()>, Receiver<()>);

#[derive(Default)]
struct Shared {
    name: Mutex<Option<&'static str>>,
    languages: Mutex<Vec<String>>,
    /// The only thing every page says, in the place of `sentence`.
    says: Mutex<Option<String>>,
    broken: Mutex<Vec<u32>>,
    calls: Mutex<Vec<(u32, String)>>,
    gate: Mutex<Option<Gate>>,
}

#[derive(Clone, Default)]
pub struct FakeOcr(Arc<Shared>);

impl FakeOcr {
    pub fn with(languages: &[&str]) -> Self {
        let fake = Self::default();
        fake.install(languages);
        fake
    }

    /// The languages the system has from now on.
    pub fn install(&self, languages: &[&str]) {
        *self.0.languages.lock().unwrap() = languages.iter().map(|&tag| tag.into()).collect();
    }

    pub fn rename(&self, name: &'static str) {
        *self.0.name.lock().unwrap() = Some(name);
    }

    pub fn say(&self, text: &str) {
        *self.0.says.lock().unwrap() = Some(text.into());
    }

    /// These pages fail from now on.
    pub fn break_pages(&self, pages: &[u32]) {
        *self.0.broken.lock().unwrap() = pages.to_vec();
    }

    /// The pages read since the last time, in order, and the language of each.
    pub fn take_calls(&self) -> Vec<(u32, String)> {
        std::mem::take(&mut self.0.calls.lock().unwrap())
    }

    /// The next page says it began in the first and waits for the second.
    pub fn hold(&self) -> (Receiver<()>, Sender<()>) {
        let (began, wait_began) = channel();
        let (go, wait_go) = channel();
        *self.0.gate.lock().unwrap() = Some((began, wait_go));
        (wait_began, go)
    }

    /// An app that reads with this engine.
    pub fn app(&self, data_dir: &Path) -> TestApp {
        let app = readyomu_lib::builder(mock_builder())
            .build(tauri::generate_context!())
            .expect("app builds");
        app.manage(Ocr::new(Arc::new(self.clone()), Arc::new(NumberedPages)));
        readyomu_lib::start(app.handle(), data_dir).expect("app starts");
        TestApp(app)
    }
}

impl OcrEngine for FakeOcr {
    fn name(&self) -> &'static str {
        self.0.name.lock().unwrap().unwrap_or("fake")
    }

    fn languages(&self) -> Vec<String> {
        self.0.languages.lock().unwrap().clone()
    }

    fn read(&self, image: &GrayImage, language: &str) -> Result<OcrReading, OcrError> {
        let page = u32::from(image.pixels[0]);
        self.0.calls.lock().unwrap().push((page, language.into()));
        let gate = self.0.gate.lock().unwrap().take();
        if let Some((began, go)) = gate {
            began.send(()).unwrap();
            go.recv_timeout(Duration::from_secs(20)).unwrap();
        }
        if self.0.broken.lock().unwrap().contains(&page) {
            return Err(OcrError::Failed);
        }
        let says = self.0.says.lock().unwrap().clone();
        let text = says.unwrap_or_else(|| sentence(page, language));
        let word = |(at, text): (usize, &str)| OcrWord {
            text: text.to_owned(),
            x: at as f64,
            y: 5.0,
            w: 1.0,
            h: 2.0,
        };
        Ok(OcrReading {
            angle: 0.0,
            lines: vec![text.split_whitespace().enumerate().map(word).collect()],
        })
    }
}

/// Pages of which one cannot be drawn.
pub struct UndrawablePage(pub u32);

impl Scans for UndrawablePage {
    fn open<'a>(
        &'a self,
        _file: Box<dyn ScanFile>,
    ) -> Result<Box<dyn ScanPages + 'a>, FormatError> {
        Ok(Box::new(Self(self.0)))
    }
}

impl ScanPages for UndrawablePage {
    fn page(&mut self, index: u32) -> Result<GrayImage, FormatError> {
        if index == self.0 {
            return Err(FormatError::InvalidBook);
        }
        Ok(numbered(index))
    }
}

/// Every pixel of a page is its number.
pub struct NumberedPages;

impl Scans for NumberedPages {
    fn open<'a>(&'a self, file: Box<dyn ScanFile>) -> Result<Box<dyn ScanPages + 'a>, FormatError> {
        Ok(Box::new(OpenPages(file)))
    }
}

/// Keeps the file open, as PDFium does.
struct OpenPages(Box<dyn ScanFile>);

impl ScanPages for OpenPages {
    fn page(&mut self, index: u32) -> Result<GrayImage, FormatError> {
        Ok(numbered(index))
    }
}

fn numbered(index: u32) -> GrayImage {
    GrayImage {
        width: 100,
        height: 200,
        pixels: vec![index as u8; 100 * 200],
    }
}
