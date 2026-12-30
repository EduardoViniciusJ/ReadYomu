//! Writing the saved words to a file for Anki.

use std::{fs, path::PathBuf};

use readyomu_domain::{Card, anki_file};

use crate::store::{Library, Word};

pub const FILE_NAME: &str = "readyomu-vocabulary.txt";

const NOT_SAVED: &str = "vocabulary_not_saved";

/// Writes the words where `choose` says, and only then records them as exported.
/// `only_new`: the ones added or corrected since they were last exported, without the
/// learned ones. Answers how many went; `None` when the user gave up.
pub fn export(
    library: &Library,
    only_new: bool,
    choose: impl FnOnce(&str) -> Option<PathBuf>,
) -> Result<Option<usize>, &'static str> {
    let words = library.words_to_export(only_new).map_err(|e| e.code())?;
    if words.is_empty() {
        return Ok(Some(0));
    }
    let Some(path) = choose(FILE_NAME) else {
        return Ok(None);
    };
    fs::write(path, anki_file(&words.iter().map(card).collect::<Vec<_>>()))
        .map_err(|_| NOT_SAVED)?;
    let exported = library.mark_exported(&words);
    exported.map_err(|e| e.code())?;
    Ok(Some(words.len()))
}

fn card(word: &Word) -> Card<'_> {
    Card {
        id: &word.id,
        word: &word.word,
        sentence: &word.sentence,
        translation: &word.translation,
        book: &word.book_title,
    }
}
