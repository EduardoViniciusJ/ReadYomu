//! What the AI does on the canvas: new cards, new arrows, and its own cards in order. What
//! the user made or moved stays.

use std::{collections::HashMap, sync::atomic::Ordering};

use readyomu_domain::{
    CanvasNodeKind, CanvasRect, NoteSource, StrokeShape, arrange, card_size, check_ai_arrows,
    check_ai_cards, free_spot,
};
use rusqlite::{Connection, OptionalExtension, Transaction};

use super::canvas::{read_node, write_edges, write_nodes};
use super::canvas_strokes::read_stroke;
use super::{CanvasEdge, CanvasNode, Library, NotePoint, StoreError, new_id};

/// A card the AI wrote. The app chooses where it goes.
pub struct NewAiCard<'a> {
    pub body: &'a str,
    /// Where in the book it leads.
    pub place: Option<NotePoint>,
    /// The card an arrow comes from, and the text of the arrow.
    pub from: Option<(&'a str, &'a str)>,
}

/// What came of an arrow the AI asked for.
pub struct AiEdge {
    pub id: String,
    /// False when it was already there; nothing changed.
    pub created: bool,
}

impl Library {
    /// Whether a new card fits, before looking for its passage, which may take long.
    pub fn check_ai_card(&self, book_id: &str, from: Option<&str>) -> Result<(), StoreError> {
        let conn = self.conn();
        if let Some(from) = from {
            check_node(&conn, book_id, from)?;
        }
        check_room(&conn, book_id)
    }

    /// Adds the card and its arrow, or none of them, and returns the id of the card. The
    /// lock is held all along: two calls at once never choose the same place.
    pub fn add_ai_card(&self, book_id: &str, card: NewAiCard) -> Result<String, StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        check_room(&tx, book_id)?;
        let nodes = nodes_of(&tx, book_id)?;
        let from = card.from.map(|(id, _)| rect_of(&nodes, id)).transpose()?;
        let mut taken: Vec<_> = nodes.iter().map(|node| node.rect).collect();
        taken.extend(drawings_of(&tx, book_id)?);
        let rect = free_spot(from, card_size(card.body), &taken).ok_or(StoreError::CanvasFull)?;
        let id = new_id();
        let node = CanvasNode {
            id: id.clone(),
            kind: CanvasNodeKind::Text,
            highlight_id: None,
            note_id: None,
            group_id: None,
            rect,
            body: card.body.to_owned(),
            color: None,
            image_id: None,
            place: card.place,
            shape: None,
            source: NoteSource::Ai,
            ai_place: Some(rect),
        };
        write_nodes(&tx, book_id, &[node], &[])?;
        if let Some((from, label)) = card.from {
            write_edges(&tx, book_id, &[new_edge(from, &id, label)])?;
        }
        tx.commit()?;
        Ok(id)
    }

    /// An arrow between two cards of the book, whoever made them, unless there is one.
    pub fn add_ai_edge(
        &self,
        book_id: &str,
        from: &str,
        to: &str,
        label: &str,
    ) -> Result<AiEdge, StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        check_node(&tx, book_id, from)?;
        check_node(&tx, book_id, to)?;
        let sql = "SELECT id FROM canvas_edges WHERE from_id = ?1 AND to_id = ?2";
        let there = tx.query_row(sql, [from, to], |row| row.get(0)).optional()?;
        if let Some(id) = there {
            return Ok(AiEdge { id, created: false });
        }
        // The disk does not tell who drew an arrow. The lock is held: nobody else counts now.
        let drawn = self.ai_arrows.load(Ordering::Relaxed) + 1;
        check_ai_arrows(drawn).map_err(|_| StoreError::AiArrowsFull)?;
        let edge = new_edge(from, to, label);
        write_edges(&tx, book_id, std::slice::from_ref(&edge))?;
        tx.commit()?;
        self.ai_arrows.store(drawn, Ordering::Relaxed);
        Ok(AiEdge {
            id: edge.id,
            created: true,
        })
    }

    /// Puts in order the cards the AI made that are still where it put them, and returns
    /// how many moved. The others are only in the way.
    pub fn arrange_ai_cards(&self, book_id: &str) -> Result<usize, StoreError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let nodes = nodes_of(&tx, book_id)?.into_iter();
        let (mut cards, fixed): (Vec<_>, Vec<_>) = nodes.partition(CanvasNode::is_placed_by_ai);
        let rects: Vec<_> = cards.iter().map(|card| card.rect).collect();
        let mut taken: Vec<_> = fixed.iter().map(|node| node.rect).collect();
        taken.extend(drawings_of(&tx, book_id)?);
        let arrows = arrows_among(&tx, book_id, &cards)?;
        let places = arrange(&rects, &arrows, &taken).ok_or(StoreError::CanvasFull)?;
        for (card, place) in cards.iter_mut().zip(places) {
            card.rect = place;
            card.ai_place = Some(place);
        }
        let mut old = rects.iter();
        cards.retain(|card| old.next() != Some(&card.rect));
        write_nodes(&tx, book_id, &cards, &[])?;
        tx.commit()?;
        Ok(cards.len())
    }
}

/// The arrows from one of `cards` to another one, as their places in the list.
fn arrows_among(
    tx: &Transaction,
    book_id: &str,
    cards: &[CanvasNode],
) -> Result<Vec<(usize, usize)>, StoreError> {
    let places = cards.iter().enumerate();
    let places: HashMap<_, _> = places.map(|(at, card)| (card.id.as_str(), at)).collect();
    let sql = "SELECT from_id, to_id FROM canvas_edges WHERE book_id = ?1
         ORDER BY created_at, rowid";
    let mut statement = tx.prepare(sql)?;
    let ends = statement.query_map([book_id], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut arrows = Vec::new();
    for ends in ends {
        let (from, to) = ends?;
        if let (Some(from), Some(to)) = (places.get(from.as_str()), places.get(to.as_str())) {
            arrows.push((*from, *to));
        }
    }
    Ok(arrows)
}

fn new_edge(from: &str, to: &str, label: &str) -> CanvasEdge {
    CanvasEdge {
        id: new_id(),
        from_id: from.to_owned(),
        to_id: to.to_owned(),
        label: label.to_owned(),
    }
}

/// Whether the AI may have one more card there. The ones of the user do not count.
fn check_room(conn: &Connection, book_id: &str) -> Result<(), StoreError> {
    let sql = "SELECT COUNT(*) FROM canvas_nodes WHERE book_id = ?1 AND source = ?2";
    let made: u32 = conn.query_row(sql, [book_id, NoteSource::Ai.tag()], |row| row.get(0))?;
    check_ai_cards(made as usize + 1).map_err(|_| StoreError::AiCardsFull)
}

/// A card of another book is as good as missing.
fn check_node(conn: &Connection, book_id: &str, id: &str) -> Result<(), StoreError> {
    let sql = "SELECT 1 FROM canvas_nodes WHERE id = ?1 AND book_id = ?2";
    let there = conn.prepare(sql)?.exists([id, book_id])?;
    there.then_some(()).ok_or(StoreError::NotFound)
}

fn nodes_of(tx: &Transaction, book_id: &str) -> Result<Vec<CanvasNode>, StoreError> {
    let sql = "SELECT * FROM canvas_nodes WHERE book_id = ?1 ORDER BY created_at, rowid";
    let mut statement = tx.prepare(sql)?;
    let nodes = statement.query_map([book_id], read_node)?;
    Ok(nodes.collect::<Result<_, _>>()?)
}

fn rect_of(nodes: &[CanvasNode], id: &str) -> Result<CanvasRect, StoreError> {
    let node = nodes.iter().find(|node| node.id == id);
    node.map(|node| node.rect).ok_or(StoreError::NotFound)
}

/// What each stroke covers.
fn drawings_of(tx: &Transaction, book_id: &str) -> Result<Vec<CanvasRect>, StoreError> {
    let mut statement = tx.prepare("SELECT * FROM canvas_strokes WHERE book_id = ?1")?;
    let strokes = statement.query_map([book_id], read_stroke)?;
    let bounds = strokes.map(|stroke| stroke.map(|stroke| bounds(&stroke.shape)));
    Ok(bounds.collect::<Result<_, _>>()?)
}

fn bounds(stroke: &StrokeShape) -> CanvasRect {
    let around = stroke.size() / 2.0;
    let range = |first: usize| {
        let places = stroke.points().iter().skip(first).step_by(2);
        let (least, most) = places.fold((f64::MAX, f64::MIN), |(least, most), place| {
            (least.min(*place), most.max(*place))
        });
        (least - around, most - least + stroke.size())
    };
    let ((x, w), (y, h)) = (range(0), range(1));
    CanvasRect { x, y, w, h }
}
