use super::*;
use crate::Arrival;

const MINUTE: i64 = 60 * 1000;
const DAY: i64 = 24 * 60 * MINUTE;

const fn at(segment: u32, offset: u32) -> Location {
    Location { segment, offset }
}

fn seen(start: Location, end: Location, arrival: Arrival) -> Visible {
    Visible {
        start,
        end,
        arrival,
    }
}

fn read(start: Location, end: Location) -> Visible {
    seen(start, end, Arrival::Reading)
}

/// Read on from its first screen.
fn passage(start: Location, end: Location, started_at: i64, ended_at: i64) -> ReadPassage {
    ReadPassage {
        start,
        end,
        started_at,
        ended_at,
        advanced: true,
        look_end: None,
    }
}

fn started(step: PassageStep) -> ReadPassage {
    match step {
        PassageStep::Start(passage) => passage,
        PassageStep::Extend(_) => panic!("it went on: {step:?}"),
    }
}

fn extended(step: PassageStep) -> ReadPassage {
    match step {
        PassageStep::Extend(passage) => passage,
        PassageStep::Start(_) => panic!("another one started: {step:?}"),
    }
}

#[test]
fn the_first_screen_starts_a_passage_that_is_only_a_look() {
    let now = read(at(0, 0), at(0, 900));
    let first = started(follow(None, now, MINUTE, BookFormat::Epub));
    assert_eq!((first.start, first.end), (at(0, 0), at(0, 900)));
    assert_eq!((first.started_at, first.ended_at), (MINUTE, MINUTE));
    assert!(!first.advanced);
}

#[test]
fn turning_the_page_goes_on_with_the_passage() {
    let first = started(follow(
        None,
        read(at(0, 0), at(0, 900)),
        0,
        BookFormat::Epub,
    ));
    let next = read(at(0, 900), at(1, 300));
    let next = extended(follow(Some(first), next, MINUTE, BookFormat::Epub));
    assert_eq!(next, passage(at(0, 0), at(1, 300), 0, MINUTE));
}

/// The same screen may be reported again, or grow with the window.
#[test]
fn the_same_place_again_is_still_a_look() {
    let first = started(follow(
        None,
        read(at(2, 0), at(2, 900)),
        0,
        BookFormat::Epub,
    ));
    let again = read(at(2, 0), at(2, 1200));
    let again = extended(follow(Some(first), again, MINUTE, BookFormat::Epub));
    assert_eq!((again.end, again.advanced), (at(2, 1200), false));
}

#[test]
fn going_back_a_page_loses_nothing() {
    let last = passage(at(1, 0), at(3, 500), 0, MINUTE);
    let back = read(at(0, 700), at(1, 100));
    let back = extended(follow(Some(last), back, 2 * MINUTE, BookFormat::Txt));
    assert_eq!(back, passage(at(0, 700), at(3, 500), 0, 2 * MINUTE));
}

#[test]
fn a_jump_starts_another_passage() {
    let last = passage(at(0, 0), at(1, 300), 0, MINUTE);
    let jump = seen(at(9, 0), at(9, 900), Arrival::Jump);
    let new = started(follow(Some(last), jump, 2 * MINUTE, BookFormat::Epub));
    assert_eq!((new.start, new.advanced), (at(9, 0), false));
}

#[test]
fn half_an_hour_without_reading_starts_another_passage() {
    let last = passage(at(0, 0), at(1, 300), 0, MINUTE);
    let next = read(at(1, 300), at(1, 900));
    let same = MINUTE + SESSION_GAP_MS;
    extended(follow(Some(last), next, same, BookFormat::Epub));
    started(follow(Some(last), next, same + 1, BookFormat::Epub));
}

/// Dragging the scroll bar of a PDF is not reading what it skips.
#[test]
fn dragging_a_pdf_far_away_starts_another_passage() {
    let last = passage(at(0, 0), at(3, 500), 0, MINUTE);
    let near = read(at(5, 0), at(5, 900));
    extended(follow(Some(last), near, 2 * MINUTE, BookFormat::Pdf));
    let far = read(at(6, 0), at(6, 900));
    started(follow(Some(last), far, 2 * MINUTE, BookFormat::Pdf));
    // Backwards too.
    let last = passage(at(40, 0), at(41, 0), 0, MINUTE);
    started(follow(Some(last), far, 2 * MINUTE, BookFormat::Pdf));
}

/// The clock of the computer may go back.
#[test]
fn a_clock_that_went_back_keeps_the_times_in_order() {
    let last = passage(at(0, 0), at(1, 300), DAY, DAY + MINUTE);
    let next = read(at(1, 300), at(1, 900));
    let next = extended(follow(Some(last), next, MINUTE, BookFormat::Epub));
    assert_eq!((next.started_at, next.ended_at), (DAY, DAY + MINUTE));
}

#[test]
fn nothing_read_is_no_session() {
    assert_eq!(last_session(&[], DAY), None);
    let look = ReadPassage {
        advanced: false,
        ..passage(at(0, 0), at(0, 900), 0, 0)
    };
    assert_eq!(last_session(&[look], DAY), None);
}

#[test]
fn the_last_session_is_the_one_before_this() {
    let old = passage(at(0, 0), at(1, 0), 0, 20 * MINUTE);
    let yesterday = passage(at(1, 0), at(2, 0), DAY, DAY + 20 * MINUTE);
    let today = passage(at(2, 0), at(2, 900), 2 * DAY, 2 * DAY + MINUTE);
    let session = last_session(&[old, yesterday, today], 2 * DAY + 2 * MINUTE);
    let session = session.expect("a session");
    assert_eq!(session.passages, [yesterday]);
    assert!(!session.current);
    // After today's ends, it is the last one.
    let session = last_session(&[old, yesterday, today], 3 * DAY);
    assert_eq!(session.expect("a session").passages, [today]);
}

#[test]
fn a_look_never_hides_the_last_session() {
    let yesterday = passage(at(1, 0), at(2, 0), 0, 20 * MINUTE);
    let look = |when: i64| ReadPassage {
        advanced: false,
        ..passage(at(2, 0), at(2, 900), when, when)
    };
    let all = [yesterday, look(DAY), look(2 * DAY)];
    let session = last_session(&all, 2 * DAY + MINUTE).expect("a session");
    assert_eq!(session.passages, [yesterday]);
}

#[test]
fn the_first_session_is_given_while_it_goes_on() {
    let now = passage(at(0, 0), at(2, 0), 0, 20 * MINUTE);
    let session = last_session(&[now], 21 * MINUTE).expect("a session");
    assert_eq!(session.passages, [now]);
    assert!(session.current);
}

#[test]
fn passages_close_in_time_are_one_session() {
    let first = passage(at(0, 0), at(1, 0), 0, 10 * MINUTE);
    let after_a_jump = passage(at(7, 0), at(8, 0), 11 * MINUTE, 20 * MINUTE);
    let session = last_session(&[first, after_a_jump], DAY).expect("a session");
    assert_eq!(session.passages, [first, after_a_jump]);
}

#[test]
fn what_was_read_twice_is_one_part() {
    let session = ReadSession {
        passages: vec![
            passage(at(7, 0), at(8, 0), 0, 1),
            passage(at(0, 0), at(2, 0), 2, 3),
            passage(at(1, 0), at(3, 0), 4, 5),
        ],
        current: false,
    };
    let parts = [(at(0, 0), at(3, 0)), (at(7, 0), at(8, 0))];
    assert_eq!(session.parts(), parts);
}

/// Dragging the scroll bar of a chapter: what is between the two screens was not read.
#[test]
fn a_screen_away_from_the_last_one_starts_another_passage() {
    let last = passage(at(2, 0), at(2, 1800), 0, MINUTE);
    for format in [BookFormat::Epub, BookFormat::Txt] {
        let next = read(at(2, 1810), at(2, 2700));
        extended(follow(Some(last), next, 2 * MINUTE, format));
        let end = read(at(2, 50_000), at(2, 50_900));
        started(follow(Some(last), end, 2 * MINUTE, format));
        // Backwards too, and to the middle of another chapter.
        let far = passage(at(2, 50_000), at(2, 50_900), 0, MINUTE);
        started(follow(Some(far), next, 2 * MINUTE, format));
        let other = read(at(3, 9_000), at(3, 9_900));
        started(follow(Some(last), other, 2 * MINUTE, format));
    }
}

#[test]
fn the_start_of_the_next_chapter_touches_the_end_of_this_one() {
    let last = passage(at(2, 0), at(2, 1800), 0, MINUTE);
    let next = read(at(3, 0), at(3, 900));
    extended(follow(Some(last), next, 2 * MINUTE, BookFormat::Epub));
    let back = passage(at(3, 0), at(3, 900), 0, MINUTE);
    let before = read(at(2, 900), at(2, 1800));
    extended(follow(Some(back), before, 2 * MINUTE, BookFormat::Epub));
}

/// Another size of the letters cuts the pages again: the start moves, nothing was read.
#[test]
fn another_size_of_the_letters_is_still_a_look() {
    let mut last = started(follow(
        None,
        read(at(2, 900), at(2, 1800)),
        0,
        BookFormat::Epub,
    ));
    for (start, end) in [(600, 1200), (900, 1500), (700, 2100), (1000, 2000)] {
        let now = read(at(2, start), at(2, end));
        last = extended(follow(Some(last), now, MINUTE, BookFormat::Epub));
        assert!(!last.advanced, "{start}..{end}");
    }
    let next = read(last.end, at(2, 4000));
    assert!(extended(follow(Some(last), next, MINUTE, BookFormat::Epub)).advanced);
}

/// Scrolling moves a few lines at a time.
#[test]
fn scrolling_past_the_first_screen_is_reading() {
    let first = read(at(2, 0), at(2, 900));
    let mut last = started(follow(None, first, 0, BookFormat::Txt));
    for (start, advanced) in [(300, false), (600, false), (900, true), (1200, true)] {
        let now = read(at(2, start), at(2, start + 900));
        last = extended(follow(Some(last), now, MINUTE, BookFormat::Txt));
        assert_eq!(last.advanced, advanced, "{start}");
    }
    assert_eq!((last.start, last.end), (at(2, 0), at(2, 2100)));
}

/// Two moves of the wheel, neither past the first screen, then a third that is.
#[test]
fn scrolling_in_large_steps_loses_no_text() {
    let mut last = started(follow(None, read(at(2, 0), at(2, 900)), 0, BookFormat::Txt));
    for start in [600, 1500] {
        let now = read(at(2, start), at(2, start + 900));
        last = extended(follow(Some(last), now, MINUTE, BookFormat::Txt));
    }
    assert_eq!(last, passage(at(2, 0), at(2, 2400), 0, MINUTE));
}
