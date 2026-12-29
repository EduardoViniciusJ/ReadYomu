//! The highlights and notes of a book, as a Markdown file.

use readyomu_domain::{BookFormat, BookLink, HighlightColor, LinkTarget, Location, UiLanguage};

use crate::library::find;
use crate::places::{Place, Places};
use crate::store::{Book, ColorNames, Highlight, Note, Store, StoreError};

/// Characters of the title kept in the file name.
const MAX_NAME_CHARS: usize = 100;
/// And bytes: some systems limit a file name to 255, suffix included.
const MAX_NAME_BYTES: usize = 200;
/// Not allowed in a file name on some system.
const NOT_IN_NAMES: &[char] = &['<', '>', ':', '"', '/', '\\', '|', '?', '*'];
/// Escaped anywhere in a line.
const MARKS: &[char] = &['\\', '`', '*', '_', '[', ']', '<', '>', '|', '~', '&', '#'];
/// Escaped only at the start of a line, where they start a list or a heading.
const LINE_MARKS: &[char] = &['-', '+', '='];

/// The file to save.
#[derive(Debug)]
pub struct NotesExport {
    /// A suggestion for the save dialog.
    pub file_name: String,
    pub markdown: String,
    /// No highlights and no notes.
    pub empty: bool,
}

/// The words of the file, in the language of the app.
struct Labels {
    note: &'static str,
    whole_book: &'static str,
    not_found: &'static str,
    nothing: &'static str,
    notes: &'static str,
    /// The text of the link back to the app.
    open: &'static str,
    /// Yellow, green, blue, pink and orange.
    colors: [&'static str; 5],
}

const PT_BR: Labels = Labels {
    note: "Nota",
    whole_book: "Livro inteiro",
    not_found: "texto não encontrado no livro",
    nothing: "Nenhum destaque ou nota.",
    notes: "notas",
    open: "Abrir no ReadYomu",
    colors: ["amarelo", "verde", "azul", "rosa", "laranja"],
};

const EN: Labels = Labels {
    note: "Note",
    whole_book: "Whole book",
    not_found: "text not found in the book",
    nothing: "No highlights or notes.",
    notes: "notes",
    open: "Open in ReadYomu",
    colors: ["yellow", "green", "blue", "pink", "orange"],
};

/// What a book removed from the library kept stays out of reach.
pub fn export(
    store: &Store,
    book_id: &str,
    language: UiLanguage,
) -> Result<NotesExport, &'static str> {
    let book = find(store, book_id)?;
    let highlights = store.library.highlights(&book.id).map_err(code)?;
    let notes = store.library.notes(&book.id).map_err(code)?;
    let places = Places::of(store, &book).map_err(code)?;
    let names = store.library.color_names().map_err(code)?;
    let labels = match language {
        UiLanguage::PtBr => &PT_BR,
        UiLanguage::En => &EN,
    };
    let items = items(highlights, notes);
    Ok(NotesExport {
        file_name: file_name(&book.title, labels),
        empty: items.is_empty(),
        markdown: markdown(&book, items, &places, labels, &names),
    })
}

fn code(error: StoreError) -> &'static str {
    error.code()
}

enum Item {
    Highlight(Highlight),
    Note(Note),
}

impl Item {
    fn target(&self) -> LinkTarget {
        match self {
            Self::Highlight(highlight) => LinkTarget::Highlight(highlight.id.clone()),
            Self::Note(note) => LinkTarget::Note(note.id.clone()),
        }
    }

    fn location(&self) -> Option<Location> {
        match self {
            Self::Highlight(highlight) => Some(highlight.passage.location),
            Self::Note(note) => note.point.as_ref().map(|point| point.location),
        }
    }
}

/// The notes of the whole book first, then everything in reading order; in the same
/// place, the highlight comes first.
fn items(highlights: Vec<Highlight>, notes: Vec<Note>) -> Vec<Item> {
    let highlights = highlights.into_iter().map(Item::Highlight);
    let mut items: Vec<Item> = highlights
        .chain(notes.into_iter().map(Item::Note))
        .collect();
    items.sort_by_key(|item| {
        let at = item.location().map(|at| (at.segment, at.offset));
        (at, matches!(item, Item::Note(_)))
    });
    items
}

fn markdown(
    book: &Book,
    items: Vec<Item>,
    places: &Places,
    labels: &Labels,
    names: &ColorNames,
) -> String {
    let mut blocks = vec![format!("# {}", escape_line(&one_line(&book.title)))];
    let author = book.author.as_deref().map(one_line);
    blocks.extend(
        author
            .filter(|author| !author.is_empty())
            .map(|a| escape_line(&a)),
    );
    if items.is_empty() {
        blocks.push(format!("*{}*", labels.nothing));
    }
    for item in items {
        blocks.push("---".into());
        blocks.extend(item_blocks(item, book, places, labels, names));
    }
    blocks.join("\n\n") + "\n"
}

fn item_blocks(
    item: Item,
    book: &Book,
    places: &Places,
    labels: &Labels,
    names: &ColorNames,
) -> Vec<String> {
    let link = back_link(&item, &book.id, labels);
    let place = item.location().map(|at| places.at(at));
    let mut blocks = Vec::new();
    let mut about = match &place {
        Some(place) => place_words(place, book.format),
        None => vec![labels.whole_book.to_owned()],
    };
    match item {
        Item::Highlight(highlight) => {
            blocks.push(quote(&highlight.passage.quote));
            blocks.extend(highlight.note.map(|text| note(&text, labels)));
            about.push(color_name(highlight.color, labels, names));
            if highlight.orphan {
                about.push(labels.not_found.to_owned());
            }
        }
        Item::Note(item) => blocks.push(note(&item.body, labels)),
    }
    about.push(link);
    blocks.push(format!("*{}*", about.join(" · ")));
    blocks
}

/// Opens the app at this item. Its address holds only ids, nothing to escape.
fn back_link(item: &Item, book_id: &str, labels: &Labels) -> String {
    let link = BookLink {
        book: book_id.to_owned(),
        target: item.target(),
    };
    format!("[{}]({})", labels.open, link.url())
}

fn place_words(place: &Place, format: BookFormat) -> Vec<String> {
    let chapter = place
        .chapter
        .as_deref()
        .map(|title| escape_line(&one_line(title)));
    let printed = place.publisher_page.as_ref();
    let estimate = place.page.map(|page| match format {
        BookFormat::Pdf => format!("p. {page}"),
        _ => format!("≈ p. {page}"),
    });
    let page = printed
        .map(|label| format!("p. {}", escape_line(&one_line(label))))
        .or(estimate);
    chapter.into_iter().chain(page).collect()
}

/// What the user calls the color, or its own name.
fn color_name(color: HighlightColor, labels: &Labels, names: &ColorNames) -> String {
    if let Some(name) = names.get(color.tag()) {
        return escape_line(name);
    }
    let index = match color {
        HighlightColor::Yellow => 0,
        HighlightColor::Green => 1,
        HighlightColor::Blue => 2,
        HighlightColor::Pink => 3,
        HighlightColor::Orange => 4,
    };
    labels.colors[index].to_owned()
}

/// Every line of the text, in a block quote.
fn quote(text: &str) -> String {
    let line = |line: &str| match escape_line(line) {
        escaped if escaped.is_empty() => ">".to_owned(),
        escaped => format!("> {escaped}"),
    };
    text.trim().lines().map(line).collect::<Vec<_>>().join("\n")
}

/// The note keeps its paragraphs and its line breaks.
fn note(text: &str, labels: &Labels) -> String {
    let mut paragraphs: Vec<Vec<String>> = vec![Vec::new()];
    for line in text.trim().lines().map(escape_line) {
        match paragraphs.last_mut() {
            Some(lines) if !line.is_empty() => lines.push(line),
            Some(lines) if !lines.is_empty() => paragraphs.push(Vec::new()),
            _ => {}
        }
    }
    let joined: Vec<String> = paragraphs.iter().map(|lines| lines.join("\\\n")).collect();
    format!("**{}:** {}", labels.note, joined.join("\n\n"))
}

/// A title or a name may hold line breaks.
fn one_line(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The text shows as written: nothing in it becomes a list, a heading, a link or HTML.
fn escape_line(line: &str) -> String {
    let line = line.trim();
    let digits = line.chars().take_while(char::is_ascii_digit).count();
    let numbered = digits > 0 && line[digits..].starts_with(['.', ')']);
    let mut escaped = String::with_capacity(line.len());
    for (index, char) in line.char_indices() {
        let starts_line = index == 0 && LINE_MARKS.contains(&char);
        if MARKS.contains(&char) || starts_line || (numbered && index == digits) {
            escaped.push('\\');
        }
        escaped.push(char);
    }
    escaped
}

fn file_name(title: &str, labels: &Labels) -> String {
    book_file_name(title, labels.notes, "md")
}

/// The title, without what a file name cannot have, and what the file is ("notes.md"
/// if nothing is left of the title).
pub fn book_file_name(title: &str, what: &str, extension: &str) -> String {
    let kept: String = title
        .chars()
        .filter(|char| !char.is_control() && !NOT_IN_NAMES.contains(char))
        .collect();
    let trim = |text: &str| text.trim_matches(['.', ' ']).to_owned();
    let mut bytes = 0;
    let short: String = trim(&one_line(&kept))
        .chars()
        .take(MAX_NAME_CHARS)
        .take_while(|char| {
            bytes += char.len_utf8();
            bytes <= MAX_NAME_BYTES
        })
        .collect();
    match trim(&short) {
        stem if stem.is_empty() => format!("{what}.{extension}"),
        stem => format!("{stem} - {what}.{extension}"),
    }
}
