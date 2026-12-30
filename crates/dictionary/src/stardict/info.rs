use super::{StarDictError, text::tidy};

/// Most words, and most other names for them, in one dictionary.
pub const MAX_WORDS: u32 = 2_000_000;

const TITLE: &str = "StarDict's dict ifo file";
const VERSIONS: [&str; 2] = ["2.4.2", "3.0.0"];

/// Longest name shown, in characters.
const MAX_NAME: usize = 120;
/// In bytes.
const MAX_WEBSITE: usize = 500;

/// What the `.ifo` says about the other files.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Header {
    pub name: String,
    /// Only a web address.
    pub website: Option<String>,
    pub words: u32,
    pub synonyms: u32,
    /// Of the index, not compressed.
    pub index_bytes: u64,
    /// The positions have 64 bits.
    pub wide: bool,
    /// The type of each part of the articles, when all have the same.
    pub types: Option<String>,
}

pub fn parse_info(text: &str) -> Result<Header, StarDictError> {
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if lines.next().map(str::trim_end) != Some(TITLE) {
        return Err(StarDictError::NotStarDict);
    }
    let fields: Vec<_> = lines.filter_map(|line| line.split_once('=')).collect();
    let field = |name: &str| {
        let found = fields.iter().find(|(field, _)| field.trim() == name);
        found.map(|(_, value)| value.trim())
    };
    if !field("version").is_some_and(|version| VERSIONS.contains(&version)) {
        return Err(StarDictError::NotStarDict);
    }
    let needed = |name| {
        let value = field(name).filter(|value| !value.is_empty() || name != "bookname");
        value.ok_or(StarDictError::Incomplete)
    };
    let words = count(needed("wordcount")?)?;
    if words == 0 {
        return Err(StarDictError::Corrupted);
    }
    let name = tidy(needed("bookname")?);
    if name.is_empty() {
        return Err(StarDictError::Incomplete);
    }
    Ok(Header {
        name: name.chars().take(MAX_NAME).collect(),
        website: field("website")
            .filter(|site| is_web(site))
            .map(str::to_owned),
        words,
        synonyms: field("synwordcount").map_or(Ok(0), count)?,
        index_bytes: number(needed("idxfilesize")?)?,
        wide: match field("idxoffsetbits") {
            None | Some("32") => false,
            Some("64") => true,
            Some(_) => return Err(StarDictError::Corrupted),
        },
        types: field("sametypesequence")
            .filter(|types| !types.is_empty())
            .map(str::to_owned),
    })
}

fn is_web(address: &str) -> bool {
    let web = address.starts_with("https://") || address.starts_with("http://");
    web && address.len() <= MAX_WEBSITE
}

fn number(text: &str) -> Result<u64, StarDictError> {
    text.parse().map_err(|_| StarDictError::Corrupted)
}

fn count(text: &str) -> Result<u32, StarDictError> {
    let count = number(text)?;
    let count = u32::try_from(count).map_err(|_| StarDictError::TooLarge)?;
    if count > MAX_WORDS {
        return Err(StarDictError::TooLarge);
    }
    Ok(count)
}

#[cfg(test)]
mod tests {
    use super::{Header, MAX_WORDS, parse_info};
    use crate::stardict::StarDictError::{self, Corrupted, Incomplete, NotStarDict, TooLarge};

    const VALID: &str = "StarDict's dict ifo file\nversion=2.4.2\nbookname=My words\n\
        wordcount=3\nidxfilesize=54\nsametypesequence=m\n";

    fn header() -> Header {
        Header {
            name: "My words".to_owned(),
            website: None,
            words: 3,
            synonyms: 0,
            index_bytes: 54,
            wide: false,
            types: Some("m".to_owned()),
        }
    }

    fn refused(from: &str, to: &str) -> StarDictError {
        let text = VALID.replace(from, to);
        assert_ne!(text, VALID, "{from} is in the file");
        parse_info(&text).expect_err(to)
    }

    #[test]
    fn reads_a_valid_file() {
        assert_eq!(parse_info(VALID), Ok(header()));
        let windows = format!("\u{feff}{}", VALID.replace('\n', "\r\n"));
        assert_eq!(parse_info(&windows), Ok(header()));
    }

    #[test]
    fn reads_the_fields_that_may_be_missing() {
        let more = "synwordcount=2\nidxoffsetbits=64\nwebsite=https://example.org\nother=x\n";
        let text = format!("{VALID}{more}").replace("sametypesequence=m\n", "");
        let expected = Header {
            website: Some("https://example.org".to_owned()),
            synonyms: 2,
            wide: true,
            types: None,
            ..header()
        };
        assert_eq!(parse_info(&text), Ok(expected));
    }

    #[test]
    fn only_a_web_address_is_a_website() {
        for website in ["javascript:alert(1)", "example.org", "file:///etc", ""] {
            let read = parse_info(&format!("{VALID}website={website}\n")).unwrap();
            assert_eq!(read.website, None, "{website}");
        }
    }

    #[test]
    fn refuses_what_is_something_else() {
        assert_eq!(parse_info(""), Err(NotStarDict));
        assert_eq!(
            parse_info("StarDict's treedict ifo file\n"),
            Err(NotStarDict)
        );
        assert_eq!(refused("StarDict's dict", "A dict"), NotStarDict);
        assert_eq!(refused("version=2.4.2", "version=9"), NotStarDict);
    }

    #[test]
    fn refuses_a_file_without_what_it_needs() {
        for field in ["bookname=My words\n", "wordcount=3\n", "idxfilesize=54\n"] {
            assert_eq!(refused(field, ""), Incomplete, "{field}");
        }
        assert_eq!(refused("My words", "  "), Incomplete);
    }

    #[test]
    fn refuses_numbers_that_make_no_sense() {
        for count in ["0", "-1", "x", "", "99999999999999999999999"] {
            let error = refused("wordcount=3", &format!("wordcount={count}"));
            assert_eq!(error, Corrupted, "{count}");
        }
        assert_eq!(refused("idxfilesize=54", "idxfilesize=x"), Corrupted);
        let bits = "wordcount=3\nidxoffsetbits=16";
        assert_eq!(refused("wordcount=3", bits), Corrupted);
        let most = format!("wordcount={MAX_WORDS}");
        assert!(parse_info(&VALID.replace("wordcount=3", &most)).is_ok());
        let many = MAX_WORDS + 1;
        assert_eq!(
            refused("wordcount=3", &format!("wordcount={many}")),
            TooLarge
        );
        let synonyms = format!("wordcount=3\nsynwordcount={many}");
        assert_eq!(refused("wordcount=3", &synonyms), TooLarge);
    }

    #[test]
    fn a_name_has_no_characters_that_nobody_sees() {
        let text = VALID.replace("My words", "My \u{202e}words\u{200b}");
        assert_eq!(parse_info(&text), Ok(header()));
        assert_eq!(refused("My words", "\u{202e}"), Incomplete);
    }

    #[test]
    fn a_long_name_is_cut() {
        let text = VALID.replace("My words", &"é".repeat(500));
        assert_eq!(parse_info(&text).unwrap().name, "é".repeat(120));
    }
}
