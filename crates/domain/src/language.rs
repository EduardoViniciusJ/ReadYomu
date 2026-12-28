//! Which language a book is written in: the one of its text and, when the text
//! cannot tell, the one its file declares.

mod codes;

/// Fewer letters than this say too little about the language.
const MIN_LETTERS: usize = 60;

/// The primary tag (`en`, `pt`) of the book, from samples of its text and what
/// its file declares. `None` when neither says.
pub fn book_language(declared: Option<&str>, samples: &[&str]) -> Option<String> {
    let declared = declared.and_then(primary_tag);
    let votes: Vec<&str> = samples.iter().filter_map(|text| detected(text)).collect();
    let count = |language: &str| votes.iter().filter(|vote| **vote == language).count();
    let most = votes.iter().map(|vote| count(vote)).max();
    let winner = most.and_then(|most| {
        // In a tie the file decides between the two; without it, the first seen.
        let declared = declared.as_deref().filter(|tag| count(tag) == most);
        declared.or_else(|| votes.iter().copied().find(|vote| count(vote) == most))
    });
    winner.map(str::to_owned).or(declared)
}

/// The language of one piece of text, only when it is clear.
fn detected(text: &str) -> Option<&'static str> {
    let letters = text.chars().filter(|c| c.is_alphabetic()).take(MIN_LETTERS);
    if letters.count() < MIN_LETTERS {
        return None;
    }
    let found = whatlang::detect(text).filter(whatlang::Info::is_reliable)?;
    codes::short(found.lang().code())
}

/// `en` of `en-US`, `eng` or `EN_gb`; `None` when the file says nothing usable.
fn primary_tag(declared: &str) -> Option<String> {
    let tag = declared
        .trim()
        .split(['-', '_'])
        .next()?
        .to_ascii_lowercase();
    let letters = (2..=3).contains(&tag.len()) && tag.bytes().all(|b| b.is_ascii_lowercase());
    // Undetermined, no language, several of them, not coded.
    if !letters || ["und", "zxx", "mul", "mis"].contains(&tag.as_str()) {
        return None;
    }
    Some(codes::short(&tag).map_or(tag, str::to_owned))
}

#[cfg(test)]
mod tests;
