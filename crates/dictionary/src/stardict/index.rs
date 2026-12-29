use super::{Header, StarDictError};

/// Most bytes the articles have, also when words share them.
pub const MAX_ARTICLES: usize = 256 * 1024 * 1024;

/// A word and where its article is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item<'a> {
    pub word: &'a [u8],
    /// Always inside the articles.
    pub article: std::ops::Range<usize>,
}

/// The words, in the order of the file. `articles` is how many bytes the articles have.
pub fn parse_index<'a>(
    bytes: &'a [u8],
    header: &Header,
    articles: usize,
) -> Result<Vec<Item<'a>>, StarDictError> {
    if bytes.len() as u64 != header.index_bytes {
        return Err(StarDictError::Corrupted);
    }
    let mut rest = Reader(bytes);
    let items = rest.items(header.words, |rest| {
        let word = rest.word()?;
        let offset = if header.wide {
            u64::from_be_bytes(rest.take()?)
        } else {
            u32::from_be_bytes(rest.take()?).into()
        };
        let size = u32::from_be_bytes(rest.take()?);
        let start = usize::try_from(offset).ok()?;
        let end = start.checked_add(usize::try_from(size).ok()?)?;
        (end <= articles).then_some(Item {
            word,
            article: start..end,
        })
    });
    let items = items.ok_or(StarDictError::Corrupted)?;
    let repeated: u64 = items.iter().map(|item| item.article.len() as u64).sum();
    if repeated > MAX_ARTICLES as u64 {
        return Err(StarDictError::TooLarge);
    }
    Ok(items)
}

/// Other names for the words, each with the position of its word in the index.
pub fn parse_synonyms<'a>(
    bytes: &'a [u8],
    header: &Header,
) -> Result<Vec<(&'a [u8], usize)>, StarDictError> {
    let mut rest = Reader(bytes);
    let items = rest.items(header.synonyms, |rest| {
        let word = rest.word()?;
        let of = u32::from_be_bytes(rest.take()?);
        (of < header.words).then_some((word, of as usize))
    });
    items.ok_or(StarDictError::Corrupted)
}

/// What was not read yet.
struct Reader<'a>(&'a [u8]);

impl<'a> Reader<'a> {
    /// Exactly `count` items, and nothing after them.
    fn items<T>(
        &mut self,
        count: u32,
        mut read: impl FnMut(&mut Self) -> Option<T>,
    ) -> Option<Vec<T>> {
        // The space comes as the items do: the count may lie.
        let mut items = Vec::new();
        for _ in 0..count {
            items.push(read(self)?);
        }
        self.0.is_empty().then_some(items)
    }

    /// Up to the zero that ends it.
    fn word(&mut self) -> Option<&'a [u8]> {
        let end = self.0.iter().position(|byte| *byte == 0)?;
        let (word, rest) = self.0.split_at(end);
        self.0 = &rest[1..];
        Some(word)
    }

    fn take<const N: usize>(&mut self) -> Option<[u8; N]> {
        let (taken, rest) = self.0.split_first_chunk()?;
        self.0 = rest;
        Some(*taken)
    }
}

#[cfg(test)]
mod tests {
    use super::{Item, MAX_ARTICLES, parse_index, parse_synonyms};
    use crate::stardict::{
        Header,
        StarDictError::{Corrupted, TooLarge},
    };

    fn header(wide: bool, index: &[u8]) -> Header {
        Header {
            name: "X".to_owned(),
            website: None,
            words: 2,
            synonyms: 2,
            index_bytes: index.len() as u64,
            wide,
            types: None,
        }
    }

    fn index(wide: bool, items: &[(&str, u64, u32)]) -> Vec<u8> {
        let mut bytes = Vec::new();
        for (word, offset, size) in items {
            bytes.extend(word.as_bytes());
            bytes.push(0);
            let offset = offset.to_be_bytes();
            bytes.extend(&offset[if wide { 0 } else { 4 }..]);
            bytes.extend(size.to_be_bytes());
        }
        bytes
    }

    fn synonyms(items: &[(&str, u32)]) -> Vec<u8> {
        let mut bytes = Vec::new();
        for (word, of) in items {
            bytes.extend(word.as_bytes());
            bytes.push(0);
            bytes.extend(of.to_be_bytes());
        }
        bytes
    }

    #[test]
    fn reads_positions_of_both_sizes() {
        for wide in [false, true] {
            let bytes = index(wide, &[("a", 0, 4), ("bê", 4, 6)]);
            let expected = [
                Item {
                    word: b"a",
                    article: 0..4,
                },
                Item {
                    word: "bê".as_bytes(),
                    article: 4..10,
                },
            ];
            assert_eq!(
                parse_index(&bytes, &header(wide, &bytes), 10).unwrap(),
                expected
            );
        }
    }

    #[test]
    fn refuses_an_index_cut_anywhere() {
        for wide in [false, true] {
            let bytes = index(wide, &[("a", 0, 4), ("b", 4, 6)]);
            for end in 0..bytes.len() {
                let cut = &bytes[..end];
                // Also when the file says the size it has.
                for said in [cut, &bytes] {
                    let read = parse_index(cut, &header(wide, said), 10);
                    assert_eq!(read, Err(Corrupted), "{end}");
                }
            }
        }
    }

    #[test]
    fn refuses_an_article_outside_the_file() {
        for (offset, size) in [(0, 11), (10, 1), (u64::from(u32::MAX), u32::MAX)] {
            let bytes = index(false, &[("a", 0, 4), ("b", offset, size)]);
            let read = parse_index(&bytes, &header(false, &bytes), 10);
            assert_eq!(read, Err(Corrupted), "{offset} {size}");
        }
        let bytes = index(true, &[("a", 0, 4), ("b", u64::MAX, u32::MAX)]);
        assert_eq!(
            parse_index(&bytes, &header(true, &bytes), 10),
            Err(Corrupted)
        );
    }

    /// Many words may have the same article, but not enough of them to fill the disk.
    #[test]
    fn refuses_words_that_repeat_the_articles_too_much() {
        let half = u32::try_from(MAX_ARTICLES / 2).unwrap();
        let read = |size| {
            let bytes = index(false, &[("a", 0, size), ("b", 0, size)]);
            parse_index(&bytes, &header(false, &bytes), MAX_ARTICLES).map(|items| items.len())
        };
        assert_eq!(read(half), Ok(2));
        assert_eq!(read(half + 1), Err(TooLarge));
    }

    #[test]
    fn refuses_another_number_of_words() {
        for items in [&[("a", 0, 1)][..], &[("a", 0, 1), ("b", 0, 1), ("c", 0, 1)]] {
            let bytes = index(false, items);
            assert_eq!(
                parse_index(&bytes, &header(false, &bytes), 10),
                Err(Corrupted)
            );
        }
    }

    #[test]
    fn reads_the_other_names() {
        let bytes = synonyms(&[("c", 1), ("d", 0)]);
        let expected = [(&b"c"[..], 1), (&b"d"[..], 0)];
        assert_eq!(
            parse_synonyms(&bytes, &header(false, &[])).unwrap(),
            expected
        );
    }

    #[test]
    fn refuses_other_names_that_do_not_add_up() {
        let bytes = synonyms(&[("c", 1), ("d", 0)]);
        for end in 0..bytes.len() {
            let read = parse_synonyms(&bytes[..end], &header(false, &[]));
            assert_eq!(read, Err(Corrupted), "{end}");
        }
        let outside = synonyms(&[("c", 1), ("d", 2)]);
        assert_eq!(
            parse_synonyms(&outside, &header(false, &[])),
            Err(Corrupted)
        );
    }
}
