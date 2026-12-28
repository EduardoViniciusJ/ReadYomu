import { describe, expect, it } from "vitest";
import { type HistoryPlace, MOST_PLACES, PlaceHistory } from "./history";

const at = (segment: number, offset = 0): HistoryPlace => ({ segment, offset, cfi: `epubcfi(/6/${segment}!/4/${offset})` });

it("tells the halves of a split page apart", () => {
  const history = new PlaceHistory();
  const [left, right] = [250, 750].map((x) => ({ segment: 1, offset: 0, cfi: "", x })) as [HistoryPlace, HistoryPlace];
  history.leave(right);
  history.arrived();
  expect(history.canGoBack(left)).toBe(true);
  expect(history.canGoBack(right)).toBe(false);
  expect(history.back(left)).toEqual(right);
  history.arrived();
  expect(history.forward(right)).toEqual(left);
});

/** A reader that arrives at once, unless the test holds it. */
function reading(start = at(1)) {
  const history = new PlaceHistory();
  let here = start;
  const go = (place: HistoryPlace | null) => {
    if (place) {
      here = place;
      history.arrived();
    }
    return place;
  };
  return {
    history,
    here: () => here,
    /** By hand: turning pages or scrolling. */
    read: (place: HistoryPlace) => go(place),
    jump: (place: HistoryPlace) => {
      history.leave(here);
      go(place);
    },
    back: () => go(history.back(here)),
    forward: () => go(history.forward(here)),
    can: () => [history.canGoBack(here), history.canGoForward(here)],
  };
}

describe("PlaceHistory", () => {
  it("starts with nowhere to go", () => {
    const { back, forward, can } = reading();
    expect(can()).toEqual([false, false]);
    expect(back()).toBeNull();
    expect(forward()).toBeNull();
  });

  it("goes back to the exact place of before the jump, and forward again", () => {
    const { jump, back, forward, can } = reading(at(1, 437));
    jump(at(8));
    expect(can()).toEqual([true, false]);
    expect(back()).toEqual(at(1, 437));
    expect(can()).toEqual([false, true]);
    expect(forward()).toEqual(at(8));
    expect(can()).toEqual([true, false]);
  });

  it("walks through several jumps in order", () => {
    const { jump, back, forward } = reading();
    for (const segment of [2, 3, 4]) jump(at(segment));
    expect([back(), back(), back(), back()]).toEqual([at(3), at(2), at(1), null]);
    expect([forward(), forward(), forward(), forward()]).toEqual([at(2), at(3), at(4), null]);
  });

  it("does not keep the pages turned, only where the reader was when leaving", () => {
    const { jump, read, back, forward, can } = reading();
    for (let page = 1; page <= 10; page++) read(at(1, page * 100));
    expect(can()).toEqual([false, false]);
    jump(at(5));
    read(at(5, 300));
    expect(back()).toEqual(at(1, 1000));
    // Forward goes to where the reader got to, not to where the jump landed.
    expect(forward()).toEqual(at(5, 300));
  });

  it("forgets the way forward on a new jump", () => {
    const { jump, back, forward, can } = reading();
    jump(at(2));
    jump(at(3));
    back();
    jump(at(9));
    expect(can()).toEqual([true, false]);
    expect(forward()).toBeNull();
    expect([back(), back()]).toEqual([at(2), at(1)]);
  });

  it("never offers a step that stays in the same place", () => {
    const { jump, back, can } = reading();
    // The entry of the table of contents where the reader already is, twice.
    jump(at(1));
    jump(at(1));
    expect(can()).toEqual([false, false]);
    expect(back()).toBeNull();
    jump(at(2));
    jump(at(2));
    expect([back(), back()]).toEqual([at(1), null]);
  });

  it("tells places apart by where they are, not by how the view writes them", () => {
    const { jump, can } = reading({ ...at(4, 20), cfi: "epubcfi(/6/10!/4/2)" });
    jump({ ...at(4, 20), cfi: "epubcfi(/6/10!/4/2/1:0)" });
    expect(can()).toEqual([false, false]);
  });

  it("goes two places back on two quick clicks, before the first one arrives", () => {
    const { jump, history, here } = reading();
    jump(at(2));
    jump(at(3));
    // The view still says 3 in both.
    expect(history.back(here())).toEqual(at(2));
    expect(history.back(here())).toEqual(at(1));
    history.arrived();
    expect(history.forward(at(1))).toEqual(at(2));
    history.arrived();
    expect(history.forward(at(2))).toEqual(at(3));
  });

  it("gives up a jump that did not arrive yet", () => {
    const history = new PlaceHistory();
    history.leave(at(1, 50));
    expect(history.canGoBack(at(1, 50))).toBe(true);
    expect(history.back(at(1, 50))).toEqual(at(1, 50));
    // Nobody knows where it was going.
    expect(history.canGoForward(at(1, 50))).toBe(false);
  });

  it("keeps one place for two jumps in a hurry", () => {
    const history = new PlaceHistory();
    history.leave(at(1));
    history.leave(at(1));
    history.arrived();
    expect(history.back(at(6))).toEqual(at(1));
    history.arrived();
    expect(history.back(at(1))).toBeNull();
  });

  it("keeps nothing before the first page is on screen", () => {
    const history = new PlaceHistory();
    history.leave(null);
    history.arrived();
    expect(history.canGoBack(at(3))).toBe(false);
    expect(history.back(at(3))).toBeNull();
  });

  it("forgets the oldest places", () => {
    const { jump, back } = reading(at(0));
    for (let segment = 1; segment <= MOST_PLACES + 5; segment++) jump(at(segment));
    const places: HistoryPlace[] = [];
    for (let place = back(); place; place = back()) places.push(place);
    expect(places).toHaveLength(MOST_PLACES);
    expect(places.at(-1)).toEqual(at(5));
  });
});
