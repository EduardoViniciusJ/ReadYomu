use super::*;

const SIZE: (f64, f64) = (260.0, 100.0);

fn rect(x: f64, y: f64, w: f64, h: f64) -> CanvasRect {
    CanvasRect { x, y, w, h }
}

fn overlap(a: &CanvasRect, b: &CanvasRect) -> bool {
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

fn spot(from: Option<CanvasRect>, taken: &[CanvasRect]) -> CanvasRect {
    let spot = free_spot(from, SIZE, taken).expect("a place");
    assert_eq!((spot.w, spot.h), SIZE);
    assert_eq!(spot.check(), Ok(()), "{spot:?}");
    for other in taken {
        assert!(!overlap(&spot, other), "{spot:?} over {other:?}");
    }
    spot
}

#[test]
fn a_card_of_the_ai_has_a_short_visible_text() {
    assert_eq!(check_ai_card("Capitu"), Ok(()));
    assert_eq!(check_ai_card(&"a".repeat(1_000)), Ok(()));
    for empty in ["", " \n\t "] {
        assert_eq!(check_ai_card(empty), Err(DomainError::EmptyCard));
    }
    // An emoji counts as two, as in the window.
    for long in ["a".repeat(1_001), "😀".repeat(501)] {
        let refused = Err(DomainError::CanvasTextTooLong);
        assert_eq!(check_ai_card(&long), refused);
    }
}

#[test]
fn a_card_grows_with_its_text_and_always_fits_the_board() {
    let (short, long) = (card_size("Capitu"), card_size(&"palavra ".repeat(100)));
    assert_eq!(short.0, long.0, "only taller");
    assert!(long.1 > 2.0 * short.1, "{short:?} {long:?}");
    // Each line counts, even an empty one.
    assert!(card_size("a\n\n\n\n\n\n\nb").1 > short.1);
    for text in ["", &"\n".repeat(1_000), &"a".repeat(1_000)] {
        let (w, h) = card_size(text);
        assert_eq!(rect(0.0, 0.0, w, h).check(), Ok(()));
        assert!(h <= 700.0, "{h}");
        assert_eq!((w.fract(), h.fract()), (0.0, 0.0), "whole pixels");
    }
}

/// A line breaks between words, so it is rarely full. On the screen both have four lines.
#[test]
fn a_card_has_room_for_the_lines_its_words_need() {
    for text in [
        "2. Filtro: areia e carvão seguram o que não afundou. A água fica transparente, mas ainda não segura.",
        "Vazamentos são achados de ouvido: de madrugada, técnicos escutam com uma haste o chiado sob o asfalto.",
    ] {
        assert_eq!(card_size(text).1, 4.0 * 20.0 + 60.0, "{text}");
    }
    // A word longer than a line takes as many as it needs.
    assert!(card_size(&"a".repeat(200)).1 >= 6.0 * 20.0 + 60.0);
}

#[test]
fn the_first_card_is_at_the_center_of_an_empty_board() {
    let first = spot(None, &[]);
    assert_eq!((first.x, first.y), (-130.0, -50.0));
}

#[test]
fn a_card_goes_to_the_right_of_the_one_it_comes_from() {
    let from = rect(10.0, 20.0, 260.0, 100.0);
    let next = spot(Some(from), &[from]);
    assert_eq!(next.y, 20.0);
    assert!(next.x >= 270.0 && next.x < 400.0, "{next:?}");
}

#[test]
fn cards_from_the_same_one_pile_up_beside_it() {
    let from = rect(0.0, 0.0, 260.0, 100.0);
    let mut taken = vec![from];
    for _ in 0..12 {
        taken.push(spot(Some(from), &taken));
    }
    // All near: nobody has to look for them.
    for card in &taken[1..] {
        assert!(card.x > 260.0 && card.x < 2_000.0, "{card:?}");
        assert!(card.y.abs() < 1_500.0, "{card:?}");
    }
}

/// What the user drew, a big group or a tall page in the way.
#[test]
fn a_card_goes_around_what_is_in_the_way() {
    let from = rect(0.0, 0.0, 260.0, 100.0);
    let wall = rect(300.5, -2_000.25, 400.0, 4_000.0);
    let group = rect(-50.0, -50.0, 5_000.0, 5_000.0);
    spot(Some(from), &[from, wall]);
    spot(Some(from), &[from, group]);
    let dot = rect(400.0, 50.0, 0.0, 0.0);
    let beside = spot(Some(from), &[from, dot]);
    let holds = beside.x <= 400.0 && beside.x + beside.w >= 400.0;
    let covers = holds && beside.y <= 50.0 && beside.y + beside.h >= 50.0;
    assert!(!covers, "over the dot: {beside:?}");
}

#[test]
fn without_a_card_to_come_from_it_goes_beside_everything() {
    let taken = [
        rect(0.0, 0.0, 260.0, 100.0),
        rect(500.0, -300.0, 260.0, 100.0),
    ];
    assert!(spot(None, &taken).x > 760.0);
}

#[test]
fn a_card_stays_on_the_board_at_its_edges() {
    let corner = rect(999_990.0, 999_990.0, 260.0, 100.0);
    spot(Some(corner), &[corner]);
    spot(None, &[corner]);
}

/// Without room between the cards, and without waiting long either.
#[test]
fn a_huge_board_still_has_a_place() {
    let (across, count) = (200, 30_000);
    let taken: Vec<_> = (0..count)
        .map(|n| {
            let (column, row) = ((n % across) as f64, (n / across) as f64);
            rect(column * 270.0, row * 110.0, 260.0, 100.0)
        })
        .collect();
    let place = spot(Some(taken[15_100]), &taken);
    // The way out through the nearest side, in the same row or column.
    assert!(
        place.y > 0.0 && place.y < 150.0 * 110.0 + 100.0,
        "{place:?}"
    );
    spot(None, &taken);
}

#[test]
fn a_board_with_no_room_says_so() {
    let everything = rect(-2_000_000.0, -2_000_000.0, 4_000_000.0, 4_000_000.0);
    assert_eq!(free_spot(None, SIZE, &[everything]), None);
    assert_eq!(free_spot(Some(everything), SIZE, &[everything]), None);
}
