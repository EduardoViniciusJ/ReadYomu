import { describe, expect, it, vi } from "vitest";
import { breakLinesAt, useFakePage } from "./fakePage";
import { forgetLines, linesBefore } from "./lineCount";
import { type Run, runsOf } from "./runs";

useFakePage();

// Lines of 24 letters: two and a bit.
const LONG = "a".repeat(50);

function show(html: string) {
  document.body.innerHTML = html;
  forgetLines(document);
  return (selector: string) => linesBefore(runsOf(document).find(({ block }) => block.matches(selector)) as Run);
}

describe("linesBefore", () => {
  it("counts the lines of the paragraphs before, and only them", () => {
    const before = show(`<p id="a">${LONG}</p><p id="b">one</p><p id="c">${LONG}</p>`);
    expect([before("#a"), before("#b"), before("#c")]).toEqual([0, 3, 4]);
  });

  it("does not count headings nor blanks, which get no color", () => {
    const before = show('<h1>Title</h1> <p id="a">one</p> <div> <p id="b">two</p> </div>');
    expect([before("#a"), before("#b")]).toEqual([0, 1]);
  });

  it("counts a line once when it has bold text or a link in it", () => {
    const before = show('<p>one <b>two</b></p><p id="b">three</p>');
    expect(before("#b")).toBe(1);
  });

  it("counts the chapter once, and again only when asked to forget", () => {
    const before = show(`<p id="a">${LONG}</p><p id="b">one</p>`);
    const rects = vi.spyOn(Range.prototype, "getClientRects");
    expect(before("#b")).toBe(3);
    const once = rects.mock.calls.length;
    expect(before("#a")).toBe(0);
    expect(before("#b")).toBe(3);
    expect(rects.mock.calls).toHaveLength(once);

    (document.querySelector("#a") as Element).textContent = "short";
    expect(before("#b")).toBe(3);
    forgetLines(document);
    expect(before("#b")).toBe(1);
  });

  it("counts again when the page took another size, as with a font that arrived late", () => {
    const before = show(`<p id="a">${LONG}</p><p id="b">one</p>`);
    expect(before("#b")).toBe(3);
    breakLinesAt(60);
    vi.spyOn(document.documentElement, "scrollWidth", "get").mockReturnValue(9000);
    expect(before("#b")).toBe(1);
  });
});
