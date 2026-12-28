import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_READING_SETTINGS } from "../../dev/sampleBackend";
import { bookStyle } from "./bookStyle";
import { LINE_STEPS } from "./lineColors";
import { clearLines, lineHighlight, paintLines } from "./linePaint";

class FakeHighlight extends Set<Range> {
  priority = 0;
  constructor(...ranges: Range[]) {
    super(ranges);
  }
}

const rects = Range.prototype.getClientRects;
const bounds = Range.prototype.getBoundingClientRect;
const box = (left: number, top: number, width: number, height = 20) => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

/** jsdom has no layout: lines of 24 letters, 10 px each. A block says where it is with `data-left`. */
beforeEach(() => {
  Range.prototype.getClientRects = function (this: Range) {
    const line = Math.floor(this.startOffset / 24);
    return [box((this.startOffset % 24) * 10, line * 20, this.toString().length * 10)] as unknown as DOMRectList;
  };
  Range.prototype.getBoundingClientRect = () => box(0, 0, 500, 700);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return box(Number((this as HTMLElement).dataset.left ?? 0), 0, 400, 100);
  });
});
afterEach(() => {
  Range.prototype.getClientRects = rects;
  Range.prototype.getBoundingClientRect = bounds;
  vi.restoreAllMocks();
  document.body.innerHTML = "";
  delete (window as { CSS?: unknown }).CSS;
  delete (window as { Highlight?: unknown }).Highlight;
});

function paint(html: string) {
  const highlights = new Map<string, FakeHighlight>();
  Object.assign(window, { CSS: { highlights }, Highlight: FakeHighlight });
  document.body.innerHTML = html;
  const visible = document.createRange();
  visible.selectNodeContents(document.body);
  paintLines(visible);
  const stepOf = (text: string) => Array.from({ length: LINE_STEPS }, (_, step) => step).find((step) => [...(highlights.get(lineHighlight(step)) ?? [])].some((range) => range.toString() === text));
  return { highlights, stepOf };
}

describe("paintLines", () => {
  it("starts each line in the color where the one before ended, without touching the page", () => {
    const html = "<p>aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii</p>";
    const { stepOf } = paint(html);
    expect(stepOf("aaaa")).toBeLessThan(stepOf("dddd")!);
    expect(stepOf("ffff")).toBeGreaterThan(stepOf("iiii")!);
    expect(document.body.innerHTML).toBe(html);
  });

  it("leaves links and code in their own color", () => {
    const { stepOf } = paint('<p>one <a href="x">two</a> <code>three</code> <b>four</b></p>');
    expect([stepOf("two"), stepOf("three")]).toEqual([undefined, undefined]);
    expect(stepOf("four")).toBeDefined();
  });

  it("colors the next page, but not the whole chapter", () => {
    const { stepOf } = paint('<p>here</p><p data-left="600">next</p><p data-left="5000">far</p>');
    expect([stepOf("here"), stepOf("next")].every((step) => step !== undefined)).toBe(true);
    expect(stepOf("far")).toBeUndefined();
  });

  it("paints a word once, in the block closest to it", () => {
    const { highlights } = paint("<div><blockquote><p>one</p></blockquote></div>");
    expect([...highlights.values()].reduce((sum, { size }) => sum + size, 0)).toBe(1);
  });

  it("stays under the marks of the search and the voice, and goes away", () => {
    const { highlights } = paint("<p>one</p>");
    expect([...highlights.values()].every(({ priority }) => priority < 0)).toBe(true);
    highlights.set("reading", new FakeHighlight());
    clearLines(document);
    expect([...highlights.keys()]).toEqual(["reading"]);
  });

  it("does nothing in an old web view", () => {
    document.body.innerHTML = "<p>one</p>";
    const visible = document.createRange();
    visible.selectNodeContents(document.body);
    expect(() => paintLines(visible)).not.toThrow();
  });
});

describe("the colors in the style of the book", () => {
  it("are there only when turned on", () => {
    expect(bookStyle(DEFAULT_READING_SETTINGS)).not.toContain("::highlight(line-");
    const style = bookStyle({ ...DEFAULT_READING_SETTINGS, lineColors: true });
    expect(style.match(/::highlight\(line-\d+\) \{ color: #[0-9a-f]{6}/gi)).toHaveLength(LINE_STEPS);
  });
});
