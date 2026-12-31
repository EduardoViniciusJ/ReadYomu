//! Which of the languages of the engine reads a book.

/// The ones the engine may have that are not written in Latin letters.
const OTHER_LETTERS: &[&str] = &[
    "am", "ar", "be", "bg", "bn", "el", "fa", "gu", "he", "hi", "hy", "ja", "ka", "kk", "km", "kn",
    "ko", "ky", "lo", "mk", "ml", "mn", "mr", "my", "ne", "or", "pa", "ps", "ru", "sd", "si", "ta",
    "te", "tg", "th", "ti", "ug", "uk", "ur", "yi", "zh",
];

/// The installed language that reads `wanted`: the same tag or, without it, the same
/// language of another country.
pub fn ocr_language(wanted: &str, installed: &[String]) -> Option<String> {
    let same_tag = installed
        .iter()
        .find(|tag| tag.eq_ignore_ascii_case(wanted));
    let reads = |tag: &&String| {
        primary(tag) == primary(wanted)
            && match (script(tag), script(wanted)) {
                (Some(one), Some(other)) => one == other,
                _ => true,
            }
    };
    same_tag.or_else(|| installed.iter().find(reads)).cloned()
}

/// Another language that reads the letters of `wanted`, though it may miss accents.
pub fn stand_in_language(wanted: &str, installed: &[String]) -> Option<String> {
    let is_latin = |tag: &str| !OTHER_LETTERS.contains(&primary(tag).as_str());
    let latin = installed.iter().find(|tag| is_latin(tag));
    latin.filter(|_| is_latin(wanted)).cloned()
}

/// `en` of `en-US`. The two Norwegians are one here, as in the languages of the books.
fn primary(tag: &str) -> String {
    let primary = tag.split('-').next().unwrap_or_default();
    match primary.to_ascii_lowercase().as_str() {
        "nb" | "nn" => "no".to_owned(),
        other => other.to_owned(),
    }
}

#[derive(PartialEq, Eq)]
enum Script {
    Simplified,
    Traditional,
}

/// The Chinese writing a tag asks for, if it does.
fn script(tag: &str) -> Option<Script> {
    if primary(tag) != "zh" {
        return None;
    }
    let mut parts = tag.split('-').skip(1);
    parts.find_map(|part| match part.to_ascii_lowercase().as_str() {
        "hans" | "cn" | "sg" => Some(Script::Simplified),
        "hant" | "tw" | "hk" | "mo" => Some(Script::Traditional),
        _ => None,
    })
}
