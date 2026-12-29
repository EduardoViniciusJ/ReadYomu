//! The highlights and notes of many books, one Markdown file each, in a chosen folder.

use std::{
    fs,
    path::{Path, PathBuf},
};

use readyomu_domain::{BookFormat, UiLanguage};
use readyomu_lib::notes_export::export;
use readyomu_lib::notes_folder::{FolderExport, export_folder};
use readyomu_lib::store::{Added, NewBook, Store, new_id};
use sha2::{Digest, Sha256};

const END: &str = "<!-- readyomu:end -->";

/// An empty data folder and an empty folder to export to, both inside `target/`.
struct Setup {
    store: Store,
    root: PathBuf,
    folder: PathBuf,
}

fn setup(test: &str) -> Setup {
    let root = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("notes-folder-{test}"));
    let _ = fs::remove_dir_all(&root);
    let folder = root.join("vault");
    fs::create_dir_all(&folder).unwrap();
    let store = Store::open(&root.join("data")).unwrap();
    Setup {
        store,
        root,
        folder,
    }
}

impl Setup {
    /// A book without highlights or notes.
    fn book(&self, title: &str) -> String {
        let book = NewBook {
            id: new_id(),
            file_hash: format!("hash of {}", new_id()),
            format: BookFormat::Epub,
            title: title.into(),
            author: None,
            language: None,
            page_count: None,
            has_cover: false,
            needs_ocr: false,
        };
        assert_eq!(self.store.library.add_book(&book).unwrap(), Added::New);
        book.id
    }

    fn note(&self, book_id: &str, body: &str) {
        self.store.library.add_note(book_id, None, body).unwrap();
    }

    fn book_with_note(&self, title: &str, body: &str) -> String {
        let book = self.book(title);
        self.note(&book, body);
        book
    }

    fn export(&self, books: &[&String]) -> FolderExport {
        let ids: Vec<String> = books.iter().map(|id| (*id).clone()).collect();
        export_folder(&self.store, &self.folder, &ids, UiLanguage::PtBr).unwrap()
    }

    /// The names in the folder, sorted.
    fn names(&self) -> Vec<String> {
        let entries = fs::read_dir(&self.folder).unwrap();
        let mut names: Vec<String> = entries
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    fn read(&self, name: &str) -> String {
        fs::read_to_string(self.folder.join(name)).unwrap()
    }

    fn write(&self, name: &str, text: &str) {
        fs::write(self.folder.join(name), text).unwrap();
    }
}

#[test]
fn each_book_gets_a_file_with_its_id_and_the_same_markdown() {
    let setup = setup("one-each");
    let dom = setup.book_with_note("Dom Casmurro", "Ler de novo");
    let iracema = setup.book_with_note("Iracema", "Bonito");

    let done = setup.export(&[&dom, &iracema]);

    assert_eq!(done.written, 2);
    assert_eq!(
        setup.names(),
        ["Dom Casmurro - notas.md", "Iracema - notas.md"]
    );
    let file = setup.read("Dom Casmurro - notas.md");
    let markdown = export(&setup.store, &dom, UiLanguage::PtBr)
        .unwrap()
        .markdown;
    assert!(
        file.starts_with(&format!("---\nreadyomu_id: {dom}\nreadyomu_hash: ")),
        "{file}"
    );
    assert!(
        file.ends_with(&format!("\n---\n\n{markdown}\n{END}\n")),
        "{file}"
    );
}

#[test]
fn only_the_chosen_books_are_written_and_a_repeated_one_once() {
    let setup = setup("chosen");
    let dom = setup.book_with_note("Dom Casmurro", "a");
    setup.book_with_note("Iracema", "b");

    let done = setup.export(&[&dom, &dom]);

    assert_eq!(done.written, 1);
    assert_eq!(setup.names(), ["Dom Casmurro - notas.md"]);
}

#[test]
fn exporting_again_updates_the_file_without_a_copy() {
    let setup = setup("again");
    let book = setup.book_with_note("Livro", "primeira");
    setup.export(&[&book]);
    let first = setup.read("Livro - notas.md");

    assert_eq!(setup.export(&[&book]).written, 1);
    assert_eq!(setup.read("Livro - notas.md"), first);

    setup.note(&book, "segunda");
    setup.export(&[&book]);
    assert_eq!(setup.names(), ["Livro - notas.md"]);
    let updated = setup.read("Livro - notas.md");
    assert!(updated.contains("primeira"), "{updated}");
    assert!(updated.contains("segunda"), "{updated}");
}

#[test]
fn a_renamed_file_is_still_the_file_of_the_book() {
    let setup = setup("renamed");
    let book = setup.book_with_note("Livro", "primeira");
    setup.export(&[&book]);
    let renamed = setup.folder.join("Meu resumo.md");
    fs::rename(setup.folder.join("Livro - notas.md"), renamed).unwrap();

    setup.note(&book, "segunda");
    setup.export(&[&book]);

    assert_eq!(setup.names(), ["Meu resumo.md"]);
    assert!(setup.read("Meu resumo.md").contains("segunda"));
}

#[test]
fn what_the_user_wrote_outside_the_block_stays() {
    let setup = setup("kept");
    let book = setup.book_with_note("Livro", "primeira");
    setup.export(&[&book]);
    let file = setup.read("Livro - notas.md");
    let file = file.replacen("---\n", "---\ntags: [estudo]\n", 1);
    let mine = "\nMinhas ideias\n\n<b>sobre</b> o livro\n";
    setup.write("Livro - notas.md", &format!("{file}{mine}"));

    setup.note(&book, "segunda");
    let done = setup.export(&[&book]);

    assert_eq!((done.written, done.edited.len()), (1, 0));
    let updated = setup.read("Livro - notas.md");
    assert!(updated.starts_with("---\ntags: [estudo]\n"), "{updated}");
    assert!(updated.contains("segunda"), "{updated}");
    assert!(updated.ends_with(&format!("{END}\n{mine}")), "{updated}");
}

/// The hash the app writes for a block, to build the file of an earlier version.
fn hash(block: &str) -> String {
    Sha256::digest(block.trim().as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[test]
fn a_file_exported_before_the_links_gets_them_and_keeps_the_rest() {
    let setup = setup("before-links");
    let book = setup.book_with_note("Livro", "primeira");
    let block = "# Livro\n\n---\n\n**Nota:** primeira\n\n*Livro inteiro*\n";
    let properties = format!("readyomu_id: {book}\nreadyomu_hash: {}", hash(block));
    let mine = "\nMinhas ideias\n";
    let old = format!("---\n{properties}\n---\n\n{block}\n{END}\n{mine}");
    setup.write("Livro - notas.md", &old);

    let done = setup.export(&[&book]);

    assert_eq!((done.written, done.edited.len()), (1, 0));
    let updated = setup.read("Livro - notas.md");
    let link = format!("[Abrir no ReadYomu](readyomu://open/{book}/note/");
    assert!(updated.contains(&link), "{updated}");
    assert!(updated.ends_with(&format!("{END}\n{mine}")), "{updated}");
}

#[test]
fn line_endings_changed_by_an_editor_are_not_an_edit() {
    let setup = setup("crlf");
    let book = setup.book_with_note("Livro", "primeira");
    setup.export(&[&book]);
    let file = setup.read("Livro - notas.md").replace('\n', "\r\n");
    setup.write("Livro - notas.md", &file);

    setup.note(&book, "segunda");
    let done = setup.export(&[&book]);

    assert_eq!((done.written, done.edited.len()), (1, 0));
    assert!(setup.read("Livro - notas.md").contains("segunda"));
}

#[test]
fn an_edited_block_is_not_overwritten_and_is_reported() {
    let setup = setup("edited");
    let changed = setup.book_with_note("Mudado", "primeira");
    let unmarked = setup.book_with_note("Sem marca", "primeira");
    setup.export(&[&changed, &unmarked]);
    let mine = setup
        .read("Mudado - notas.md")
        .replace("primeira", "minha versão");
    setup.write("Mudado - notas.md", &mine);
    let cut = setup.read("Sem marca - notas.md").replace(END, "");
    setup.write("Sem marca - notas.md", &cut);

    setup.note(&changed, "segunda");
    let done = setup.export(&[&changed, &unmarked]);

    assert_eq!(done.written, 0);
    assert_eq!(done.edited, ["Mudado - notas.md", "Sem marca - notas.md"]);
    assert_eq!(setup.read("Mudado - notas.md"), mine);
    assert_eq!(setup.read("Sem marca - notas.md"), cut);
    assert_eq!(setup.names().len(), 2);
}

#[test]
fn a_file_of_the_user_with_the_same_name_is_left_alone() {
    let setup = setup("taken");
    let book = setup.book_with_note("Livro", "nota");
    setup.write("livro - NOTAS.md", "do usuário");

    setup.export(&[&book]);
    setup.export(&[&book]);

    assert_eq!(setup.read("livro - NOTAS.md"), "do usuário");
    assert_eq!(setup.names(), ["Livro - notas (2).md", "livro - NOTAS.md"]);
}

#[test]
fn two_books_with_the_same_title_get_two_files() {
    let setup = setup("same-title");
    let first = setup.book_with_note("Livro", "do primeiro");
    let second = setup.book_with_note("Livro", "do segundo");

    setup.export(&[&first, &second]);
    setup.export(&[&second, &first]);

    assert_eq!(setup.names(), ["Livro - notas (2).md", "Livro - notas.md"]);
    assert!(setup.read("Livro - notas.md").contains("do primeiro"));
    assert!(setup.read("Livro - notas (2).md").contains("do segundo"));
}

#[test]
fn no_title_takes_a_file_out_of_the_folder() {
    let setup = setup("inside");
    let titles = ["../../fora", r"..\..\outro", r"C:\Windows\x", "///", "CON"];
    let books: Vec<String> = titles
        .iter()
        .map(|title| setup.book_with_note(title, "nota"))
        .collect();

    let done = setup.export(&books.iter().collect::<Vec<_>>());

    assert_eq!(done.written, titles.len());
    assert_eq!(setup.names().len(), titles.len());
    let mut around: Vec<_> = fs::read_dir(&setup.root)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    around.sort();
    assert_eq!(around, ["data", "vault"]);
}

#[test]
fn a_long_title_fits_the_name_limit_of_every_system() {
    let setup = setup("long");
    let first = setup.book_with_note(&"漢".repeat(300), "a");
    let second = setup.book_with_note(&"漢".repeat(300), "b");

    assert_eq!(setup.export(&[&first, &second]).written, 2);

    let names = setup.names();
    assert_eq!(names.len(), 2);
    for name in names {
        assert!(name.len() <= 255, "{} bytes", name.len());
    }
}

#[test]
fn a_book_without_notes_gets_no_file_but_an_old_file_is_updated() {
    let setup = setup("empty");
    let empty = setup.book("Vazio");
    let book = setup.book("Livro");
    let note = setup.store.library.add_note(&book, None, "nota").unwrap();

    let done = setup.export(&[&empty, &book]);
    assert_eq!((done.written, done.empty), (1, 1));
    assert_eq!(setup.names(), ["Livro - notas.md"]);

    setup.store.library.delete_note(&note).unwrap();
    let done = setup.export(&[&book]);
    assert_eq!((done.written, done.empty), (1, 0));
    let file = setup.read("Livro - notas.md");
    assert!(file.contains("Nenhum destaque ou nota."), "{file}");
}

#[test]
fn nothing_else_in_the_folder_changes() {
    let setup = setup("others");
    let book = setup.book_with_note("Livro", "nota");
    setup.write("diário.md", "---\ntags: [meu]\n---\ntexto");
    setup.write("foto.png", "png");
    fs::create_dir(setup.folder.join("Livro - notas.md")).unwrap();

    setup.export(&[&book]);
    setup.export(&[&book]);

    assert_eq!(setup.read("diário.md"), "---\ntags: [meu]\n---\ntexto");
    assert_eq!(setup.read("foto.png"), "png");
    assert_eq!(
        setup.names(),
        [
            "Livro - notas (2).md",
            "Livro - notas.md",
            "diário.md",
            "foto.png"
        ]
    );
}

#[test]
fn a_folder_that_takes_no_files_says_so() {
    let setup = setup("no-folder");
    let book = setup.book_with_note("Livro", "nota");
    let file = setup.root.join("a-file");
    fs::write(&file, "x").unwrap();

    let refused = export_folder(&setup.store, &file, &[book], UiLanguage::PtBr);

    assert_eq!(refused.map(|done| done.written), Err("notes_not_saved"));
    assert_eq!(fs::read_to_string(&file).unwrap(), "x");
}
