use super::*;
use crate::canvas::{MAX_AI_ARROWS, MAX_AI_CARDS};

fn card(x: f64, y: f64, h: f64) -> CanvasRect {
    CanvasRect { x, y, w: 260.0, h }
}

fn overlap(a: &CanvasRect, b: &CanvasRect) -> bool {
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/// Arranges and checks what always holds: the same sizes, on the board, nothing over
/// anything, and a second time changes nothing.
fn arranged(
    cards: &[CanvasRect],
    arrows: &[(usize, usize)],
    fixed: &[CanvasRect],
) -> Vec<CanvasRect> {
    let placed = arrange(cards, arrows, fixed).expect("there is room");
    assert_eq!(placed.len(), cards.len());
    for (index, (new, old)) in placed.iter().zip(cards).enumerate() {
        assert_eq!((new.w, new.h), (old.w, old.h));
        assert_eq!(new.check(), Ok(()));
        let others = placed[index + 1..].iter().chain(fixed);
        for other in others {
            assert!(!overlap(new, other), "{new:?} over {other:?}");
        }
    }
    let again = arrange(&placed, arrows, fixed).expect("there is room");
    assert_eq!(again, placed, "it was already in order");
    placed
}

/// As they are when the AI just made them: all from the first one, in a pile.
fn pile(count: usize) -> Vec<CanvasRect> {
    let cards = (0..count).map(|n| card(0.0, n as f64 * 200.0, 100.0 + (n % 3) as f64 * 35.0));
    cards.collect()
}

#[test]
fn a_tree_goes_from_left_to_right() {
    // 0 → 1, 2; 1 → 3, 4.
    let placed = arranged(&pile(5), &[(0, 1), (0, 2), (1, 3), (1, 4)], &[]);
    let x = |n: usize| placed[n].x;
    assert!(x(0) + 260.0 < x(1) && x(1) + 260.0 < x(3), "{placed:?}");
    assert_eq!((x(1), x(3)), (x(2), x(4)));
    // In the order of the arrows, from top to bottom.
    assert!(placed[1].y < placed[2].y && placed[3].y < placed[4].y);
    // The first card stays: the user is looking at it.
    assert_eq!(placed[0], pile(5)[0]);
}

#[test]
fn a_card_is_at_the_middle_of_the_ones_it_leads_to() {
    let cards = vec![card(0.0, 0.0, 100.0); 4];
    let placed = arranged(&cards, &[(0, 1), (0, 2), (0, 3)], &[]);
    assert_eq!(placed[0].y, placed[2].y);
}

#[test]
fn what_is_fixed_stays_clear() {
    let fixed = [
        CanvasRect {
            x: 300.5,
            y: -500.25,
            w: 400.0,
            h: 1_000.0,
        },
        card(0.0, 900.0, 100.0),
    ];
    let placed = arranged(&pile(6), &[(0, 1), (0, 2), (1, 3), (2, 4), (2, 5)], &fixed);
    assert!(placed[0].x < placed[1].x);
}

#[test]
fn circles_repeated_arrows_and_loose_cards_are_fine() {
    let circle = [(0, 1), (1, 2), (2, 0)];
    let placed = arranged(&pile(3), &circle, &[]);
    assert!(placed[0].x < placed[1].x && placed[1].x < placed[2].x);
    let mixed = [(0, 1), (0, 1), (1, 1), (0, 3), (2, 3), (4, 5), (5, 4)];
    let placed = arranged(&pile(7), &mixed, &[]);
    // A loose card has nowhere better to be.
    assert_eq!(placed[6], pile(7)[6]);
    assert_eq!(arrange(&[], &[], &[]), Some(vec![]));
}

/// An arrow to a card that is not among them is one of the user's.
#[test]
fn an_arrow_to_nowhere_is_left_out() {
    let placed = arranged(&pile(2), &[(0, 1), (0, 9), (7, 1)], &[]);
    assert!(placed[0].x < placed[1].x);
}

#[test]
fn separate_trees_do_not_mix() {
    let placed = arranged(&pile(4), &[(0, 1), (2, 3)], &[]);
    assert!(placed[0].x < placed[1].x && placed[2].x < placed[3].x);
}

/// The most cards the AI has, in the shapes that ask the most of it.
#[test]
fn all_the_cards_of_the_ai_are_arranged() {
    let count = MAX_AI_CARDS;
    let cards = vec![card(0.0, 0.0, 100.0); count];
    let star: Vec<_> = (1..count).map(|n| (0, n)).collect();
    let chain: Vec<_> = (1..count).map(|n| (n - 1, n)).collect();
    let mut dense: Vec<_> = (1..count).map(|n| ((n - 1) / 3, n)).collect();
    dense.extend((0..MAX_AI_ARROWS - dense.len()).map(|n| (n % count, (n * 7) % count)));
    for arrows in [star, chain, dense] {
        let placed = arrange(&cards, &arrows, &[]).expect("there is room");
        let again = arrange(&placed, &arrows, &[]).expect("there is room");
        assert_eq!(again, placed);
        for (index, a) in placed.iter().enumerate() {
            assert_eq!(a.check(), Ok(()));
            let over = placed[index + 1..].iter().any(|b| overlap(a, b));
            assert!(!over, "card {index}");
        }
    }
}

#[test]
fn a_board_with_no_room_says_so() {
    let everything = CanvasRect {
        x: -2_000_000.0,
        y: -2_000_000.0,
        w: 4_000_000.0,
        h: 4_000_000.0,
    };
    assert_eq!(arrange(&pile(2), &[(0, 1)], &[everything]), None);
}
