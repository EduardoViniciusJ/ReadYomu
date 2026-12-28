import { describe, expect, it } from "vitest";
import { counter, navigable, neighbor, onScreen } from "./order";
import { highlight } from "./testHighlight";

const first = highlight("first", { segment: 0, offset: 10 });
const second = highlight("second", { segment: 0, offset: 500, color: "green" });
const third = highlight("third", { segment: 3, offset: 0 });
const fourth = highlight("fourth", { segment: 7, offset: 80, color: "green" });
const all = [first, second, third, fourth];
const ids = (list: { id: string }[]) => list.map(({ id }) => id);
const at = (segment: number, offset = 0) => ({ segment, offset });

describe("navigable", () => {
  it("puts the highlights in the order of the book", () => {
    expect(ids(navigable([fourth, second, third, first], null))).toEqual(["first", "second", "third", "fourth"]);
  });

  it("keeps the older one first when two start in the same place", () => {
    const older = highlight("older", { segment: 1, offset: 5, createdAt: 1 });
    const newer = highlight("newer", { segment: 1, offset: 5, createdAt: 2 });
    expect(ids(navigable([newer, older], null))).toEqual(["older", "newer"]);
  });

  it("keeps only one color when asked to", () => {
    expect(ids(navigable(all, "green"))).toEqual(["second", "fourth"]);
    expect(navigable(all, "pink")).toEqual([]);
  });

  it("leaves out the ones whose text was not found", () => {
    const lost = highlight("lost", { segment: 2, offset: 0, orphan: true });
    expect(ids(navigable([...all, lost], null))).toEqual(["first", "second", "third", "fourth"]);
  });
});

describe("onScreen", () => {
  const visible = { start: at(0, 100), end: at(3, 0) };

  it("is true from the first to the last point on screen", () => {
    expect([at(0, 100), at(1, 0), at(3, 0)].map((place) => onScreen(place, visible))).toEqual([true, true, true]);
  });

  it("is false before and after", () => {
    expect([at(0, 99), at(3, 1)].map((place) => onScreen(place, visible))).toEqual([false, false]);
  });
});

describe("neighbor", () => {
  it("goes to the one after and before the current one, wherever the reader is", () => {
    expect(neighbor(all, "second", at(7), 1)?.id).toBe("third");
    expect(neighbor(all, "second", at(7), -1)?.id).toBe("first");
  });

  it("goes round at both ends", () => {
    expect(neighbor(all, "fourth", at(0), 1)?.id).toBe("first");
    expect(neighbor(all, "first", at(0), -1)?.id).toBe("fourth");
  });

  it("without a current one, starts from the place of the reader", () => {
    expect(neighbor(all, null, at(2), 1)?.id).toBe("third");
    expect(neighbor(all, null, at(2), -1)?.id).toBe("second");
  });

  it("counts a highlight at the top of the screen as ahead, not behind", () => {
    expect(neighbor(all, null, at(3, 0), 1)?.id).toBe("third");
    expect(neighbor(all, null, at(3, 0), -1)?.id).toBe("second");
  });

  it("goes round from a place before the first or after the last", () => {
    expect(neighbor(all, null, at(9), 1)?.id).toBe("first");
    expect(neighbor(all, null, at(0), -1)?.id).toBe("fourth");
  });

  it("starts from the place when the current one is filtered out", () => {
    expect(neighbor([second, fourth], "third", at(3), 1)?.id).toBe("fourth");
  });

  it("stays on the only one there is", () => {
    expect(neighbor([third], "third", at(3), 1)?.id).toBe("third");
  });

  it("has nowhere to go without highlights", () => {
    expect(neighbor([], null, at(0), 1)).toBeNull();
  });
});

describe("counter", () => {
  it("says which one, of how many", () => {
    expect(counter(all, "third")).toEqual({ at: 3, total: 4 });
  });

  it("says only how many without a current one in the list", () => {
    expect(counter(all, null)).toEqual({ at: null, total: 4 });
    expect(counter([second, fourth], "third")).toEqual({ at: null, total: 2 });
  });
});
