//! Puts linked cards in order: each tree from left to right, a column for each step.

use super::CanvasRect;
use super::spot::{GAP, GAP_ACROSS, nearest_free};

/// Where each of `cards` goes, in the same order. An arrow is a pair of indexes of `cards`,
/// and no card ends over another one nor over what is `fixed`. `None` when the board has no
/// room. Each tree stays where its first card is, or goes whole to the nearest free place,
/// so a second time changes nothing.
pub fn arrange(
    cards: &[CanvasRect],
    arrows: &[(usize, usize)],
    fixed: &[CanvasRect],
) -> Option<Vec<CanvasRect>> {
    let mut placed = cards.to_vec();
    let mut taken = fixed.to_vec();
    for tree in trees(cards.len(), arrows) {
        let inside = layout(cards, &tree);
        let (root, first) = (cards[tree[0].card], inside.cards[0]);
        let want = CanvasRect {
            x: root.x - first.x,
            y: root.y - first.y,
            ..inside.around
        };
        let around = nearest_free(want, &taken)?;
        for (step, card) in tree.iter().zip(&inside.cards) {
            let (x, y) = (around.x + card.x, around.y + card.y);
            placed[step.card] = CanvasRect { x, y, ..*card };
            placed[step.card].check().ok()?;
        }
        taken.push(around);
    }
    Some(placed)
}

/// A card in its tree.
struct Step {
    card: usize,
    /// In the list of the tree; the first card has none.
    parent: Option<usize>,
    depth: usize,
}

/// Every card once, each after the one that leads to it and in the order of the arrows. A
/// card two others lead to goes with the first one, and a circle starts at its first card.
fn trees(count: usize, arrows: &[(usize, usize)]) -> Vec<Vec<Step>> {
    let mut next = vec![Vec::new(); count];
    let mut has_parent = vec![false; count];
    for &(from, to) in arrows {
        if from < count && to < count && from != to {
            next[from].push(to);
            has_parent[to] = true;
        }
    }
    let mut seen = vec![false; count];
    let starts = (0..count).filter(|card| !has_parent[*card]);
    let mut trees = Vec::new();
    for start in starts.chain(0..count) {
        if !seen[start] {
            trees.push(tree_from(start, &next, &mut seen));
        }
    }
    trees
}

/// With a list in place of calls inside calls: a chain may be as long as the board.
fn tree_from(start: usize, next: &[Vec<usize>], seen: &mut [bool]) -> Vec<Step> {
    let mut tree = Vec::new();
    let mut waiting = vec![(start, None, 0)];
    while let Some((card, parent, depth)) = waiting.pop() {
        if std::mem::replace(&mut seen[card], true) {
            continue;
        }
        let here = Some(tree.len());
        tree.push(Step {
            card,
            parent,
            depth,
        });
        // The last one in is the first one out.
        waiting.extend(next[card].iter().rev().map(|to| (*to, here, depth + 1)));
    }
    tree
}

/// A tree with its top left corner at zero.
struct Layout {
    /// In the order of the tree.
    cards: Vec<CanvasRect>,
    around: CanvasRect,
}

/// Each card has a band as tall as itself or as all it leads to, and is at its middle.
fn layout(cards: &[CanvasRect], tree: &[Step]) -> Layout {
    let columns = columns(cards, tree);
    let (heights, below) = heights(cards, tree);
    // Where the band of each card starts, and where the next one it leads to goes.
    let mut free = vec![0.0; tree.len()];
    let mut placed = Vec::with_capacity(tree.len());
    for (index, step) in tree.iter().enumerate() {
        let top = step.parent.map_or(0.0, |parent| free[parent]);
        if let Some(parent) = step.parent {
            free[parent] += heights[index] + GAP;
        }
        free[index] = top + ((heights[index] - below[index]) / 2.0).floor();
        let card = cards[step.card];
        placed.push(CanvasRect {
            x: columns[step.depth],
            y: top + ((heights[index] - card.h) / 2.0).floor(),
            ..card
        });
    }
    let right = placed.iter().map(|card| card.x + card.w);
    let around = CanvasRect {
        x: 0.0,
        y: 0.0,
        w: right.fold(0.0, f64::max),
        h: heights[0],
    };
    Layout {
        cards: placed,
        around,
    }
}

/// Where each column starts: after the widest card of the one before.
fn columns(cards: &[CanvasRect], tree: &[Step]) -> Vec<f64> {
    let deepest = tree.iter().map(|step| step.depth).max().unwrap_or(0);
    let mut widths = vec![0.0_f64; deepest + 1];
    for step in tree {
        widths[step.depth] = widths[step.depth].max(cards[step.card].w);
    }
    let start = |x: &mut f64, width: f64| {
        let here = *x;
        *x += width + GAP_ACROSS;
        Some(here)
    };
    widths.into_iter().scan(0.0, start).collect()
}

/// Of the band of each card, and of all it leads to one below the other.
fn heights(cards: &[CanvasRect], tree: &[Step]) -> (Vec<f64>, Vec<f64>) {
    let mut heights = vec![0.0; tree.len()];
    let mut below = vec![0.0_f64; tree.len()];
    // From the end: what a card leads to comes after it.
    for (index, step) in tree.iter().enumerate().rev() {
        heights[index] = below[index].max(cards[step.card].h);
        if let Some(parent) = step.parent {
            let gap = if below[parent] > 0.0 { GAP } else { 0.0 };
            below[parent] += heights[index] + gap;
        }
    }
    (heights, below)
}

#[cfg(test)]
mod tests;
