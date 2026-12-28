import { describe, expect, it, vi } from "vitest";
import type { FoliateView } from "../../vendor/foliate-js/view.js";
import { topOfScreen } from "./topOfScreen";

/** A chapter in a frame `above` pixels higher than the top of the reader. */
function chapter({ flow = "scrolled", above = 500, writingMode = "horizontal-tb" } = {}) {
  const doc = document.implementation.createHTMLDocument("page");
  doc.body.innerHTML = "<p>The line at the top.</p>";
  const range = doc.createRange();
  range.setStart(doc.querySelector("p")?.firstChild as Text, 4);
  const caretRangeFromPoint = vi.fn(() => range);
  const frameElement = { getBoundingClientRect: () => ({ top: 56 - above, width: 700 }) };
  Object.defineProperty(doc, "defaultView", { value: { frameElement, getComputedStyle: () => ({ writingMode }) } });
  Object.assign(doc, { caretRangeFromPoint });
  const renderer = { getAttribute: () => flow, getContents: () => [{ index: 3, doc }] } as unknown as FoliateView["renderer"];
  return { found: () => topOfScreen({ renderer, top: 56 }), range, caretRangeFromPoint };
}

describe("topOfScreen", () => {
  it("finds the text at the top while scrolling, counted inside the frame", () => {
    const { found, range, caretRangeFromPoint } = chapter();
    expect(found()).toEqual({ index: 3, range });
    expect(caretRangeFromPoint).toHaveBeenCalledExactlyOnceWith(350, 501);
  });

  it("starts at the chapter when it begins lower than the screen", () => {
    const { found, caretRangeFromPoint } = chapter({ above: -40 });
    found();
    expect(caretRangeFromPoint).toHaveBeenCalledExactlyOnceWith(350, 1);
  });

  it("leaves the pages and the vertical text to foliate", () => {
    expect(chapter({ flow: "paginated" }).found()).toBeNull();
    expect(chapter({ writingMode: "vertical-rl" }).found()).toBeNull();
    expect(topOfScreen({ renderer: undefined, top: 0 })).toBeNull();
  });
});
