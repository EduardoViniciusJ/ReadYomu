//! The languages of the online translators and the names each one gives them.

/// The ones both services have, by their primary tag.
const LANGUAGES: [&str; 25] = [
    "ar", "cs", "da", "de", "el", "en", "es", "fi", "fr", "hi", "hu", "id", "it", "ja", "ko", "nl",
    "pl", "pt", "ro", "ru", "sv", "th", "tr", "uk", "vi",
];

/// The tag without what changes nothing: `pt` for `pt-BR`, `en` for `EN-gb`. European
/// Portuguese and the two ways to write Chinese are kept apart. `None` for an unknown
/// language.
pub fn known(tag: &str) -> Option<&'static str> {
    let tag = tag.to_ascii_lowercase();
    if !tag.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return None;
    }
    let mut parts = tag.split('-');
    let primary = parts.next()?;
    let rest: Vec<&str> = parts.collect();
    match primary {
        "zh" => Some(chinese(&rest)),
        "pt" if rest.contains(&"pt") => Some("pt-PT"),
        _ => LANGUAGES.into_iter().find(|known| *known == primary),
    }
}

/// Simplified or traditional. The script says it; without one, the region does.
fn chinese(rest: &[&str]) -> &'static str {
    let has = |part| rest.contains(&part);
    let traditional = ["tw", "hk", "mo"].into_iter().any(has);
    if has("hant") || (traditional && !has("hans")) {
        "zh-TW"
    } else {
        "zh-CN"
    }
}

/// Whether there is something to translate between two known languages. An empty
/// source is detected by the service.
pub fn supports(from: Option<&str>, to: &str) -> bool {
    let Some(to) = known(to) else {
        return false;
    };
    from.is_none_or(|from| known(from).is_some_and(|from| from != to))
}

/// The tags to offer as the language of the text.
pub fn sources() -> Vec<&'static str> {
    LANGUAGES.iter().copied().chain(["zh"]).collect()
}

/// The tags to offer as the language of the translation, with their variants.
pub fn targets() -> Vec<&'static str> {
    let others = LANGUAGES.iter().copied().filter(|tag| *tag != "pt");
    others.chain(["pt-BR", "pt-PT", "zh-CN", "zh-TW"]).collect()
}
