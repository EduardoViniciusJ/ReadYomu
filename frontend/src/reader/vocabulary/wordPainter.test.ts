import { afterEach, describe, expect, it, vi } from "vitest";
import { createWordPainter } from "./wordPainter";

afterEach(() => {
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

/** jsdom has no highlights: a set stands for the one of the browser. */
function fakeHighlights() {
  const registry = new Map<string, Set<Range>>();
  vi.stubGlobal("CSS", { highlights: registry });
  vi.stubGlobal("Highlight", Set);
  return () => Array.from(registry.get("vocabulary") ?? [], (range) => range.toString());
}

describe("createWordPainter", () => {
  it("adds its words to the ones of the other side and takes only its own away", () => {
    const painted = fakeHighlights();
    document.body.innerHTML = "<p id='a'>spice</p><p id='b'>worm</p>";
    const [first, second] = [createWordPainter(), createWordPainter()];
    first.paint([document.getElementById("a") as Node], ["spice"]);
    second.paint([document.getElementById("b") as Node], ["worm"]);
    expect(painted()).toEqual(["spice", "worm"]);
    first.paint([document.getElementById("a") as Node], []);
    expect(painted()).toEqual(["worm"]);
  });

  it("tells the word under the pointer", () => {
    fakeHighlights();
    document.body.innerHTML = "<p>the spice</p>";
    const rect = { left: 10, right: 50, top: 0, bottom: 20 } as DOMRect;
    Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList;
    const painter = createWordPainter();
    painter.paint([document.body], ["spice"]);
    expect(painter.wordAt(document, 20, 10)).toEqual({ word: "spice", rect });
    expect(painter.wordAt(document, 60, 10)).toBeNull();
    Reflect.deleteProperty(Range.prototype, "getClientRects");
  });
});
