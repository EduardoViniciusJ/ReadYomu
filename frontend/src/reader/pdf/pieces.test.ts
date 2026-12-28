import { describe, expect, it } from "vitest";
import type { PageRect, PageTurn, PdfPageView } from "../../contracts";
import { type Piece, piecesOf, placeAt, PLAIN_VIEW, progressAt, rectToPage, rectToPiece, seenUntil, spotOf, toPage, toPiece, placeAbove, progressOf } from "./pieces";

const TALL = { width: 600, height: 800 };
const SHEET = { width: 1200, height: 800 };
const WHOLE = { x: 0, y: 0, w: 1, h: 1 };
const CONTENT = { odd: { x: 0.1, y: 0.2, w: 0.7, h: 0.6 }, even: { x: 0.2, y: 0.2, w: 0.7, h: 0.6 } };
const TURNS: PageTurn[] = [0, 90, 180, 270];

const view = (next: Partial<PdfPageView>): PdfPageView => ({ ...PLAIN_VIEW, ...next });
const only = (pieces: Piece[], at = 0) => pieces[at] as Piece;

function expectRect(found: PageRect | undefined, wanted: PageRect) {
  for (const side of ["x", "y", "w", "h"] as const) expect(found?.[side], side).toBeCloseTo(wanted[side], 6);
}

/** Every mix of the three adjustments, over a sheet and a tall page. */
const MIXES = TURNS.flatMap((turn) =>
  [false, true].flatMap((cropMargins) => [false, true].map((splitPages) => ({ turn, cropMargins, splitPages, content: CONTENT }))),
);
const nameOf = ({ turn, cropMargins, splitPages }: (typeof MIXES)[number]) => `turn ${turn}${cropMargins ? ", cut" : ""}${splitPages ? ", split" : ""}`;

describe("piecesOf", () => {
  it("is one whole page after the other with everything off", () => {
    const pieces = piecesOf([TALL, SHEET], PLAIN_VIEW);
    expect(pieces).toEqual([
      { page: 0, turn: 0, half: null, area: WHOLE, size: TALL },
      { page: 1, turn: 0, half: null, area: WHOLE, size: SHEET },
    ]);
  });

  it("turns every page, and a page with a turn of its own by that one", () => {
    const pieces = piecesOf([TALL, TALL, TALL], view({ turn: 90, pageTurns: [{ page: 1, turn: 0 }, { page: 2, turn: 180 }] }));
    expect(pieces.map(({ turn }) => turn)).toEqual([90, 0, 180]);
    expect(pieces.map(({ size }) => size)).toEqual([{ width: 800, height: 600 }, TALL, TALL]);
  });

  it("splits a sheet in two, the left half first, and leaves a tall page whole", () => {
    const pieces = piecesOf([TALL, SHEET, TALL], view({ splitPages: true }));
    expect(pieces.map(({ page, half }) => [page, half])).toEqual([[0, null], [1, "first"], [1, "second"], [2, null]]);
    expectRect(pieces[1]?.area, { x: 0, y: 0, w: 0.5, h: 1 });
    expectRect(pieces[2]?.area, { x: 0.5, y: 0, w: 0.5, h: 1 });
    expect(pieces[1]?.size).toEqual({ width: 600, height: 800 });
  });

  it("splits what is a sheet once turned", () => {
    // Clockwise, the bottom of the page goes to the left.
    const pieces = piecesOf([TALL], view({ splitPages: true, turn: 90 }));
    expect(pieces).toHaveLength(2);
    expectRect(pieces[0]?.area, { x: 0, y: 0.5, w: 1, h: 0.5 });
    expectRect(pieces[1]?.area, { x: 0, y: 0, w: 1, h: 0.5 });
    expect(piecesOf([SHEET], view({ splitPages: true, turn: 90 }))).toHaveLength(1);
  });

  it("cuts the margins, which are not the same in odd and even pages", () => {
    const [first, second] = piecesOf([TALL, TALL], view({ cropMargins: true, content: CONTENT }));
    // Page 1, an odd one, has the index 0.
    expectRect(first?.area, CONTENT.odd);
    expectRect(second?.area, CONTENT.even);
    expect(first?.size.width).toBeCloseTo(420);
    expect(first?.size.height).toBeCloseTo(480);
  });

  it("keeps the margins until they are measured, and while the user does not want them cut", () => {
    expect(only(piecesOf([TALL], view({ cropMargins: true }))).area).toEqual(WHOLE);
    expect(only(piecesOf([TALL], view({ content: CONTENT }))).area).toEqual(WHOLE);
  });

  it("shows more of a page printed outside of the common area", () => {
    const inks = new Map([[0, { x: 0.05, y: 0.5, w: 0.2, h: 0.45 }]]);
    const [first, second] = piecesOf([TALL, TALL], view({ cropMargins: true, content: CONTENT }), inks);
    expectRect(first?.area, { x: 0.05, y: 0.2, w: 0.75, h: 0.75 });
    expectRect(second?.area, CONTENT.even);
  });

  it("cuts the margins of each half of a sheet, never past its middle", () => {
    const pieces = piecesOf([SHEET], view({ cropMargins: true, splitPages: true, content: CONTENT }));
    expectRect(pieces[0]?.area, { x: 0.1, y: 0.2, w: 0.4, h: 0.6 });
    expectRect(pieces[1]?.area, { x: 0.5, y: 0.2, w: 0.3, h: 0.6 });
  });

  it("keeps the whole half when all that is printed is in the other one", () => {
    const left = { x: 0.1, y: 0.1, w: 0.3, h: 0.8 };
    const pieces = piecesOf([SHEET], view({ cropMargins: true, splitPages: true, content: { odd: left, even: left } }));
    expectRect(pieces[1]?.area, { x: 0.5, y: 0, w: 0.5, h: 1 });
  });
});

describe("points and rectangles", () => {
  it("puts the corner of the page where the turn takes it", () => {
    const corner = (turn: PageTurn) => toPiece(only(piecesOf([TALL], view({ turn }))), { x: 0, y: 0 });
    expect(TURNS.map(corner)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
  });

  it("is outside of the piece when it is in the other half", () => {
    const [first, second] = piecesOf([SHEET], view({ splitPages: true }));
    expect(toPiece(first as Piece, { x: 0.75, y: 0.3 }).x).toBeCloseTo(1.5);
    expect(toPiece(second as Piece, { x: 0.75, y: 0.3 }).x).toBeCloseTo(0.5);
  });

  it("turns a line of text along with the page", () => {
    const line = { x: 0.1, y: 0.2, w: 0.6, h: 0.05 };
    expectRect(rectToPiece(only(piecesOf([TALL], view({ turn: 90 }))), line), { x: 0.75, y: 0.1, w: 0.05, h: 0.6 });
    expectRect(rectToPiece(only(piecesOf([TALL], view({ turn: 180 }))), line), { x: 0.3, y: 0.75, w: 0.6, h: 0.05 });
  });

  it.each(MIXES.map((mix) => [nameOf(mix), mix] as const))("goes there and back: %s", (_, mix) => {
    const line = { x: 0.3, y: 0.4, w: 0.15, h: 0.05 };
    for (const piece of piecesOf([SHEET, TALL], view(mix))) {
      const { x, y, w, h } = piece.area;
      const [start, end] = [toPiece(piece, { x, y }), toPiece(piece, { x: x + w, y: y + h })];
      // The area of the piece is all of it, whatever the turn.
      expect(Math.min(start.x, end.x)).toBeCloseTo(0, 6);
      expect(Math.max(start.x, end.x)).toBeCloseTo(1, 6);
      expect(Math.min(start.y, end.y)).toBeCloseTo(0, 6);
      expect(Math.max(start.y, end.y)).toBeCloseTo(1, 6);
      const back = toPage(piece, toPiece(piece, { x: 0.37, y: 0.81 }));
      expect(back.x).toBeCloseTo(0.37, 6);
      expect(back.y).toBeCloseTo(0.81, 6);
      expectRect(rectToPage(piece, rectToPiece(piece, line)), line);
    }
  });
});

describe("the place to save", () => {
  it("is the height alone in a whole, upright page, as it always was", () => {
    const pieces = piecesOf([TALL, TALL], PLAIN_VIEW);
    expect(placeAt(pieces, { piece: 1, down: 0.25 })).toEqual({ page: 1, offset: 250 });
    expect(spotOf(pieces, { page: 1, offset: 250 })).toEqual({ piece: 1, down: 0.25 });
  });

  it("tells the halves of a sheet apart", () => {
    const pieces = piecesOf([TALL, SHEET], view({ splitPages: true }));
    expect(placeAt(pieces, { piece: 1, down: 0.3 })).toEqual({ page: 1, offset: 300, x: 250 });
    expect(placeAt(pieces, { piece: 2, down: 0.3 })).toEqual({ page: 1, offset: 300, x: 750 });
  });

  it("opens what was saved without the half in the first one", () => {
    const pieces = piecesOf([TALL, SHEET], view({ splitPages: true }));
    expect(spotOf(pieces, { page: 1, offset: 300 })).toEqual({ piece: 1, down: 0.3 });
  });

  it("counts the blank cut from the top and the bottom as part of the page", () => {
    const pieces = piecesOf([TALL], view({ cropMargins: true, content: CONTENT }));
    expect(placeAt(pieces, { piece: 0, down: 0 }).offset).toBe(0);
    expect(placeAt(pieces, { piece: 0, down: 0.5 }).offset).toBe(500);
    expect(placeAt(pieces, { piece: 0, down: 1 }).offset).toBe(1000);
    expect(spotOf(pieces, { page: 0, offset: 100 })).toEqual({ piece: 0, down: 0 });
    expect(spotOf(pieces, { page: 0, offset: 900 })).toEqual({ piece: 0, down: 1 });
  });

  it.each(MIXES.map((mix) => [nameOf(mix), mix] as const))("comes back to the same spot: %s", (_, mix) => {
    const pieces = piecesOf([SHEET, TALL], view(mix));
    for (let piece = 0; piece < pieces.length; piece++) {
      for (const down of [0, 0.4, 1]) {
        const spot = spotOf(pieces, placeAt(pieces, { piece, down }));
        expect(spot.piece).toBe(piece);
        // Kept in thousandths of the page.
        expect(Math.abs(spot.down - down)).toBeLessThan(0.003);
      }
    }
  });

  it("survives cutting, splitting and turning the page half way round, both ways", () => {
    const upright = piecesOf([SHEET], PLAIN_VIEW);
    const place = { page: 0, offset: 420, x: 750 };
    for (const change of [{ splitPages: true }, { cropMargins: true, content: CONTENT }, { splitPages: true, turn: 180 as const }]) {
      const pieces = piecesOf([SHEET], view(change));
      const kept = placeAt(pieces, spotOf(pieces, place));
      expect(spotOf(upright, kept).down).toBeCloseTo(0.42, 2);
    }
  });

  it("starts the page over when the text now runs the other way and nobody knows how far across it was", () => {
    for (const turn of [90, 270] as const) {
      expect(spotOf(piecesOf([TALL], view({ turn })), { page: 0, offset: 700 })).toEqual({ piece: 0, down: 0 });
    }
  });

  it("stays in the book", () => {
    const pieces = piecesOf([TALL, SHEET], view({ splitPages: true }));
    expect(spotOf(pieces, { page: 9, offset: 0 }).piece).toBe(2);
    expect(spotOf([], { page: 0, offset: 0 })).toEqual({ piece: 0, down: 0 });
  });
});

describe("how far the reading went", () => {
  const pieces = piecesOf([TALL, SHEET, TALL, TALL], view({ splitPages: true }));

  it("is the same as before with everything off", () => {
    expect(progressAt(piecesOf([TALL, TALL], PLAIN_VIEW), { piece: 1, down: 0.5 })).toBeCloseTo(0.75);
  });

  it("goes through one half and then the other", () => {
    const at = (piece: number, down: number) => progressAt(pieces, { piece, down }) * 4;
    expect([at(1, 0), at(1, 0.5), at(2, 0), at(2, 0.5), at(3, 0)].map((pages) => Number(pages.toFixed(3)))).toEqual([1, 1.25, 1.5, 1.75, 2]);
  });

  it("is never before the start, also from the bottom of one half to the top of the other", () => {
    // The first half was all on screen, so the height of the page was seen to the end.
    expect(seenUntil(pieces, { piece: 1, down: 0.9 }, { piece: 2, down: 0.2 })).toMatchObject({ page: 1, offset: 1000 });
    expect(seenUntil(pieces, { piece: 1, down: 0.1 }, { piece: 1, down: 0.6 })).toMatchObject({ page: 1, offset: 600 });
    expect(seenUntil(pieces, { piece: 2, down: 0.5 }, { piece: 3, down: 0.1 })).toMatchObject({ page: 2, offset: 100 });
    // Upside down, further down the screen is further up the page.
    const turned = piecesOf([TALL], view({ turn: 180 }));
    const start = placeAt(turned, { piece: 0, down: 0.2 });
    expect(start.offset).toBe(800);
    expect(seenUntil(turned, { piece: 0, down: 0.2 }, { piece: 0, down: 0.7 }).offset).toBeGreaterThanOrEqual(start.offset);
  });
});

describe("placeAbove", () => {
  const sheet = [{ width: 1200, height: 800 }];
  const line = { x: 0.6, y: 0.5, w: 0.3, h: 0.02 };
  const place = { page: 0, offset: 500, x: 750 };
  const above = (view: Partial<typeof PLAIN_VIEW>) => placeAbove(piecesOf(sheet, { ...PLAIN_VIEW, ...view }), place, line);

  it("leaves some of the page before the highlight", () => {
    expect(above({})).toEqual({ page: 0, offset: 470 });
    expect(above({ splitPages: true })).toEqual({ page: 0, offset: 470, x: 750 });
  });

  it("goes by the side of the line that is up when the page is turned", () => {
    // Its left side is up, at 0.6 of the page.
    expect(above({ turn: 90 })).toEqual({ page: 0, offset: 500, x: 570 });
    expect(above({ turn: 270 })).toEqual({ page: 0, offset: 500, x: 930 });
  });
});

describe("progressOf", () => {
  it("knows nothing before the pages are known", () => {
    expect(progressOf([], { page: 0, offset: 0 })).toBeNull();
  });
});
