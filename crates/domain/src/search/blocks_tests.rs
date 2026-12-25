use super::*;
use crate::{BookFormat, BookSearch, SearchCursor};

/// The blocks whose original piece may have the query, and that have its trigrams.
fn found_in(raw: &str, text: &str) -> usize {
    let query = SearchQuery::parse(raw).unwrap();
    let trigrams = query.trigrams().expect("long enough");
    let has = |block: &Block| {
        trigrams.iter().all(|t| block.folded.contains(t.as_str()))
            && query.may_be_in(&text[block.from..block.to])
    };
    blocks(text).iter().filter(|block| has(block)).count()
}

#[test]
fn a_short_text_is_one_folded_block() {
    let text = "Meu  CORAÇÃO\n“bate”";
    let expected = Block {
        folded: "meu coracao \"bate\"".into(),
        from: 0,
        to: text.len(),
    };
    assert_eq!(blocks(text), [expected]);
    assert_eq!(blocks(""), []);
}

#[test]
fn blocks_overlap_and_cover_the_whole_text() {
    let text = "ação 😀 ".repeat(2_000);
    let blocks = blocks(&text);
    assert!(blocks.len() > 1);
    assert_eq!(blocks[0].from, 0);
    assert_eq!(blocks.last().unwrap().to, text.len());
    for pair in blocks.windows(2) {
        assert!(pair[0].folded.chars().count() == BLOCK_CHARS);
        let tail: String = pair[0]
            .folded
            .chars()
            .skip(BLOCK_CHARS - OVERLAP_CHARS)
            .collect();
        assert!(pair[1].folded.starts_with(&tail));
    }
    // Every piece is cut between characters.
    assert!(blocks.iter().all(|b| text.get(b.from..b.to).is_some()));
}

#[test]
fn a_phrase_is_found_wherever_a_block_ends() {
    let phrase = "Coração\n partido 😀 ao meio";
    for before in BLOCK_CHARS - 40..BLOCK_CHARS + 5 {
        let text = format!("{}{phrase}{}", "é".repeat(before), "x".repeat(3_000));
        assert!(
            found_in("coracao partido 😀 ao meio", &text) >= 1,
            "at {before}"
        );
    }
}

#[test]
fn the_longest_query_is_found_wherever_a_block_ends() {
    let phrase: String = ('a'..='z').cycle().take(200).collect();
    for before in (BLOCK_CHARS - 201..BLOCK_CHARS + 2).step_by(7) {
        let text = format!("{}{phrase}{}", "-".repeat(before), "-".repeat(3_000));
        assert!(found_in(&phrase, &text) >= 1, "at {before}");
    }
    // Folding makes each of these three characters.
    let korean = "각".repeat(200);
    let text = format!("{}{korean}", "-".repeat(BLOCK_CHARS - 100));
    assert!(found_in(&korean, &text) >= 1);
}

#[test]
fn trigrams_are_folded_and_do_not_repeat() {
    let trigrams = |raw| SearchQuery::parse(raw).unwrap().trigrams();
    assert_eq!(trigrams("ÁCA"), Some(vec!["aca".into()]));
    let mut found = trigrams("acacac").unwrap();
    found.sort();
    assert_eq!(found, ["aca", "cac"]);
    assert_eq!(trigrams("a\"b"), Some(vec!["a\"b".into()]));
    // Too short to have one.
    for raw in ["só", "eu", "é", "愛"] {
        assert_eq!(trigrams(raw), None, "{raw}");
    }
}

#[test]
fn a_piece_with_the_same_trigrams_but_not_the_phrase_is_refused() {
    let query = SearchQuery::parse("abcab").unwrap();
    assert!(query.may_be_in("x ABCÁB x"));
    assert!(!query.may_be_in("abca bcab"));
}

#[test]
fn a_limited_search_goes_on_from_its_cursor() {
    let text = "um dois um dois um dois um";
    let query = || SearchQuery::parse("um").unwrap();
    let mut first = BookSearch::new(query(), BookFormat::Txt, None).limit(3);
    assert!(!first.feed(0, text));
    let first = first.finish().unwrap();
    assert_eq!(first.hits.len(), 3);
    let cursor = SearchCursor::parse(&first.next_cursor.unwrap()).unwrap();
    let mut rest = BookSearch::new(query(), BookFormat::Txt, Some(cursor));
    rest.feed(0, text);
    let rest = rest.finish().unwrap();
    assert_eq!(rest.hits.len(), 1);
    assert_eq!(rest.hits[0].locator.offset, 24);
    assert_eq!(rest.next_cursor, None);
}
