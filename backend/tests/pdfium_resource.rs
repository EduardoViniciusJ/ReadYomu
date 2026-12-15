//! The app finds PDFium in its resource folder. Its own test binary: PDFium
//! binds once per process, so no other test here may load it from elsewhere.

#[path = "../../crates/formats/tests/sample_pdf/mod.rs"]
mod sample_pdf;

use readyomu_lib::import::pdfium_dir;

/// The Tauri build copies `bundle.resources` next to the app's executable: the
/// resource folder of `tauri dev` and of the Windows app.
#[test]
fn pdf_is_read_with_the_pdfium_of_the_resource_folder() {
    let test_exe = std::env::current_exe().unwrap();
    let resources = test_exe.ancestors().nth(2).expect("target/<profile>");
    let pdf = sample_pdf::Pdf::with_text().bytes();

    let readers = readyomu_formats::readers(&pdfium_dir(resources));
    let reader = readyomu_domain::pick_reader(&readers, "book.pdf", &pdf).expect("PDF reader");

    let book = reader.read(&pdf).expect("PDFium loads and reads the PDF");
    assert!(!book.segments[0].text.is_empty());
}
