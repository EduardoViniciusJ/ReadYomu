use super::*;

fn query(raw: &str) -> SearchQuery {
    SearchQuery::parse(raw).expect("valid query")
}

/// Searches the segments, numbered from 0, from the start or from `cursor`.
fn page(
    format: BookFormat,
    raw: &str,
    cursor: Option<&str>,
    segments: &[&str],
) -> Result<SearchPage, DomainError> {
    let cursor = cursor.map(SearchCursor::parse).transpose()?;
    let first = cursor.map_or(0, SearchCursor::segment);
    let mut search = BookSearch::new(query(raw), format, cursor);
    for (number, text) in (0_u32..).zip(segments).skip(first as usize) {
        if !search.feed(number, text) {
            break;
        }
    }
    search.finish()
}

fn hits(raw: &str, segments: &[&str]) -> Vec<SearchHit> {
    page(BookFormat::Epub, raw, None, segments).unwrap().hits
}

fn matched(raw: &str, text: &str) -> Vec<String> {
    let found = hits(raw, &[text]).into_iter();
    found.map(|hit| hit.snippet.matched).collect()
}

fn at(segment: u32, offset: u32) -> Location {
    Location { segment, offset }
}

#[test]
fn accents_are_ignored_both_ways() {
    assert_eq!(matched("coracao", "Meu coração."), ["coração"]);
    assert_eq!(matched("coração", "sem acento: coracao"), ["coracao"]);
    assert_eq!(matched("PÊSSEGO", "um pessego"), ["pessego"]);
    // Already decomposed: `c` + cedilla, `a` + tilde.
    let decomposed = "corac\u{327}a\u{303}o";
    assert_eq!(matched("coracao", decomposed), [decomposed]);
    assert_eq!(matched("coração", decomposed), [decomposed]);
}

#[test]
fn case_is_ignored() {
    assert_eq!(matched("CORAÇÃO", "o Coração bate"), ["Coração"]);
    assert_eq!(matched("água", "ÁGUA VIVA"), ["ÁGUA"]);
}

#[test]
fn quotes_around_the_query_are_dropped() {
    let text = "disse ele: coração partido";
    for raw in [
        "\"coração partido\"",
        "“coração partido”",
        "«coração partido»",
        "  \" coração partido \"  ",
    ] {
        assert_eq!(matched(raw, text), ["coração partido"], "query {raw}");
    }
}

#[test]
fn typographic_quotes_match_straight_ones() {
    assert_eq!(matched("don't", "I don’t know"), ["don’t"]);
    assert_eq!(
        matched("disse \"não\"", "e disse “não” baixo"),
        ["disse “não"]
    );
}

#[test]
fn phrase_broken_across_lines_is_found() {
    let found = matched("coração partido", "o coração\r\n   partido");
    assert_eq!(found, ["coração partido"]);
}

#[test]
fn parts_of_words_short_words_and_japanese_are_found() {
    assert_eq!(matched("mente", "Simplesmente, mentes").len(), 2);
    assert_eq!(matched("só", "só eu, so você").len(), 2);
    assert_eq!(matched("東京", "東京は東京"), ["東京", "東京"]);
}

#[test]
fn hits_do_not_overlap() {
    assert_eq!(matched("aa", "aaaaa").len(), 2);
}

#[test]
fn empty_queries_are_refused() {
    for raw in ["", "   ", "\"\"", "“ ”", "\n\t", "\u{301}"] {
        assert_eq!(
            SearchQuery::parse(raw),
            Err(DomainError::EmptyQuery),
            "query {raw:?}"
        );
    }
}

#[test]
fn queries_longer_than_the_limit_are_refused() {
    let longest = "ç".repeat(MAX_QUERY_CHARS);
    assert!(SearchQuery::parse(&longest).is_ok());
    let longer = format!("{longest}a");
    assert_eq!(SearchQuery::parse(&longer), Err(DomainError::QueryTooLong));
}

#[test]
fn epub_and_txt_locators_count_utf16_units() {
    // The emoji takes two UTF-16 units, like in JavaScript.
    let found = hits("coração", &["capítulo", "😀 é coração"]);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].locator, at(1, 5));
}

#[test]
fn pdf_locators_point_to_the_top_of_the_page() {
    let pages = ["nada", "um coração", "outro coração e mais coração"];
    let found = page(BookFormat::Pdf, "coracao", None, &pages).unwrap().hits;
    let locators: Vec<_> = found.iter().map(|hit| hit.locator).collect();
    assert_eq!(locators, [at(1, 0), at(2, 0), at(2, 0)]);
}

#[test]
fn snippet_keeps_the_original_text_around_the_hit() {
    let text = "Era uma vez\num coração\nque batia forte.";
    let found = hits("coracao", &[text]);
    let expected = Snippet {
        before: "Era uma vez um ".into(),
        matched: "coração".into(),
        after: " que batia forte.".into(),
    };
    assert_eq!(found[0].snippet, expected);
}

#[test]
fn snippet_context_is_limited() {
    let text = format!("{}coração{}", "a".repeat(500), "b".repeat(500));
    let snippet = &hits("coração", &[&text])[0].snippet;
    assert!((20..=60).contains(&snippet.before.chars().count()));
    assert!((20..=60).contains(&snippet.after.chars().count()));
}

#[test]
fn snippet_is_serialized_with_a_match_field() {
    let found = page(BookFormat::Txt, "b", None, &["abc"]).unwrap();
    let json = serde_json::to_value(found).unwrap();
    let expected = serde_json::json!({
        "hits": [{
            "locator": { "segment": 0, "offset": 1 },
            "snippet": { "before": "a", "match": "b", "after": "c" }
        }],
        "nextCursor": null
    });
    assert_eq!(json, expected);
}

#[test]
fn large_book_is_paged_in_order_without_repeats() {
    let segments: Vec<String> = (0..1000)
        .map(|n| format!("Capítulo {n}. O coração bate; o CORACAO para."))
        .collect();
    let segments: Vec<&str> = segments.iter().map(String::as_str).collect();
    let mut all = Vec::new();
    let mut cursor: Option<String> = None;
    loop {
        let next = page(BookFormat::Epub, "coração", cursor.as_deref(), &segments).unwrap();
        assert!(next.hits.len() <= PAGE_SIZE);
        all.extend(next.hits.into_iter().map(|hit| hit.locator));
        match next.next_cursor {
            Some(next) => cursor = Some(next),
            None => break,
        }
    }
    assert_eq!(all.len(), 2000);
    assert!(all.windows(2).all(|pair| pair[0] < pair[1]));
    assert_eq!(all[0], at(0, 14));
    assert_eq!(all[1999].segment, 999);
}

#[test]
fn large_single_segment_finds_the_last_hit_at_the_right_offset() {
    let filler = "Linha comum de um livro grande, sem o termo.\n".repeat(50_000);
    let text = format!("{filler}Enfim, o CORAÇÃO.");
    let found = hits("coracao", &[&text]);
    assert_eq!(found.len(), 1);
    let offset = filler.encode_utf16().count() as u32 + 9;
    assert_eq!(found[0].locator, at(0, offset));
}

#[test]
fn first_page_has_a_cursor_only_when_there_is_more() {
    let text = "x ".repeat(PAGE_SIZE);
    let full = page(BookFormat::Txt, "x", None, &[&text]).unwrap();
    assert_eq!(full.hits.len(), PAGE_SIZE);
    assert_eq!(full.next_cursor, None);

    let text = "x ".repeat(PAGE_SIZE + 1);
    let more = page(BookFormat::Txt, "x", None, &[&text]).unwrap();
    assert_eq!(more.hits.len(), PAGE_SIZE);
    let last = page(BookFormat::Txt, "x", more.next_cursor.as_deref(), &[&text]).unwrap();
    assert_eq!(last.hits.len(), 1);
    assert_eq!(last.hits[0].locator, at(0, 2 * PAGE_SIZE as u32));
}

#[test]
fn malformed_cursors_are_refused() {
    let too_big = format!("{}.0", u64::from(u32::MAX) + 1);
    for raw in [
        "", "abc", "1", "1.", ".1", "1.2.3", "-1.0", "+1.0", " 1.0", "1.0 ", "1,0", "0x1.0",
        &too_big,
    ] {
        assert_eq!(
            SearchCursor::parse(raw),
            Err(DomainError::InvalidCursor),
            "cursor {raw:?}"
        );
    }
}

#[test]
fn cursors_outside_the_book_are_refused() {
    let segments = ["um coração", "dois"];
    let outside = |cursor| page(BookFormat::Epub, "coração", Some(cursor), &segments);
    // Segment past the end, and offset past the end of the segment.
    assert_eq!(outside("2.0"), Err(DomainError::InvalidCursor));
    assert_eq!(outside("1.5"), Err(DomainError::InvalidCursor));
    // The very end of a segment is a valid place to resume.
    assert_eq!(outside("1.4").unwrap().hits, []);
}

#[test]
fn error_codes_are_stable() {
    assert_eq!(DomainError::EmptyQuery.code(), "search_query_empty");
    assert_eq!(DomainError::QueryTooLong.code(), "search_query_too_long");
    assert_eq!(DomainError::InvalidCursor.code(), "invalid_cursor");
}
