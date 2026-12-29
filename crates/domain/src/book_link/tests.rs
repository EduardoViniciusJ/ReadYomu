use super::*;

const BOOK: &str = "0190b6a0-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
const ITEM: &str = "0190b6a0-ffff-7000-9000-000000000001";

fn link(target: LinkTarget) -> BookLink {
    BookLink {
        book: BOOK.into(),
        target,
    }
}

#[test]
fn a_link_has_one_form_and_reads_back_the_same() {
    for (target, kind) in [
        (LinkTarget::Highlight(ITEM.into()), "highlight"),
        (LinkTarget::Note(ITEM.into()), "note"),
    ] {
        let link = link(target);
        let url = format!("readyomu://open/{BOOK}/{kind}/{ITEM}");
        assert_eq!(link.url(), url);
        assert_eq!(BookLink::parse(&url), Some(link));
    }
}

#[test]
fn anything_else_is_refused() {
    let good = format!("readyomu://open/{BOOK}/note/{ITEM}");
    let upper = BOOK.to_uppercase();
    let refused = [
        String::new(),
        "readyomu://".into(),
        format!("https://open/{BOOK}/note/{ITEM}"),
        format!("READYOMU://open/{BOOK}/note/{ITEM}"),
        format!("readyomu:open/{BOOK}/note/{ITEM}"),
        format!("readyomu://run/{BOOK}/note/{ITEM}"),
        format!("readyomu://open/{BOOK}"),
        format!("readyomu://open/{BOOK}/note"),
        format!("readyomu://open/{BOOK}/canvas/{ITEM}"),
        format!("readyomu://open/{upper}/note/{ITEM}"),
        format!("readyomu://open/{BOOK}/note/1"),
        format!("readyomu://open/{}/note/{ITEM}", &BOOK[1..]),
        format!("readyomu://open/{}/note/{ITEM}", BOOK.replace('-', "a")),
        format!("readyomu://open/{}/note/{ITEM}", BOOK.replace('0', "g")),
        format!("readyomu://open/../note/{ITEM}"),
        format!("readyomu://open/C:\\books\\a.pdf/note/{ITEM}"),
        format!("readyomu://open/{BOOK}/note/..%2f..%2freadyomu.db"),
        format!("{good}/"),
        format!("{good}/more"),
        format!("{good}?run=1"),
        format!("{good}#top"),
        format!("{good}%20"),
        format!("{good} "),
        format!(" {good}"),
        format!("{good}\" --flag"),
        format!("{good}{}", "0".repeat(100_000)),
    ];
    for url in refused {
        let shown: String = url.chars().take(120).collect();
        assert_eq!(BookLink::parse(&url), None, "{shown:?}");
    }
}
