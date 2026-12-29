import { afterEach, beforeEach, vi } from "vitest";
import type { LineMode } from "../../../contracts";
import { paintLines } from "./index";
import { forgetLines } from "./lineCount";

/** Tests only: the CSS Custom Highlight API, which jsdom does not have. */
export class FakeHighlight extends Set<Range> {
  priority = 0;
  constructor(...ranges: Range[]) {
    super(ranges);
  }
}

const rects = Range.prototype.getClientRects;
const bounds = Range.prototype.getBoundingClientRect;
const box = (left: number, top: number, width: number, height = 20) => ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

/** Letters that fit in a line. */
let letters = 24;
/** The lines break somewhere else, as when a font arrives, and the page keeps its size. */
export const breakLinesAt = (next: number) => {
  letters = next;
};

/**
 * jsdom has no layout: lines of 24 letters, each letter 10 px long, one line every 20 px. A
 * block says where it is with `data-left` and how tall its boxes are with `data-tall`: more
 * than 20 px and they reach over the next line. It follows `direction` and `writing-mode`.
 */
export function useFakePage() {
  beforeEach(() => {
    letters = 24;
    Range.prototype.getClientRects = function (this: Range) {
      const [first, last] = [Math.floor(this.startOffset / letters), Math.floor((this.endOffset - 1) / letters)];
      const text = this.startContainer.textContent ?? "";
      return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => {
        const line = first + index;
        const [start, end] = [Math.max(this.startOffset, line * letters), Math.min(this.endOffset, (line + 1) * letters)];
        const letterBox = placed(this.startContainer, line, (start - line * letters) * 10, (end - start) * 10);
        // The hyphen of a broken word is a box of the letter after it, on the line before.
        const broken = start > 0 && start === line * letters && text[start - 1] === "\u00ad";
        return broken ? [placed(this.startContainer, line - 1, letters * 10, 6), letterBox] : [letterBox];
      }).flat() as unknown as DOMRectList;
    };
    Range.prototype.getBoundingClientRect = function (this: Range) {
      return this.startContainer === document.body ? box(0, 0, 500, 700) : blockBox(this.startContainer.parentElement);
    };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return blockBox(this);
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
}

const blockBox = (element: Element | null) => box(Number(element?.closest<HTMLElement>("[data-left]")?.dataset.left ?? 0), 0, 400, 100);

/** Where a piece of a line is on the screen, `at` pixels from where the line starts. */
function placed(node: Node, line: number, at: number, long: number): DOMRect {
  const element = node.parentElement as HTMLElement;
  const tall = Number(element.closest<HTMLElement>("[data-tall]")?.dataset.tall ?? 20);
  const { direction, writingMode } = getComputedStyle(element);
  const from = direction === "rtl" ? letters * 10 - at - long : at;
  return writingMode === "vertical-rl" ? box(1000 - line * 20 - tall, from, tall, long) : box(from, line * 20, long, tall);
}

/** Puts the text on the page and paints its lines. `stepOf` is which color a word got. */
export function paint(html: string, mode: LineMode = "three") {
  const highlights = new Map<string, FakeHighlight>();
  Object.assign(window, { CSS: { highlights }, Highlight: FakeHighlight });
  document.body.innerHTML = html;
  // In the app each chapter is a document of its own.
  forgetLines(document);
  const visible = document.createRange();
  visible.selectNodeContents(document.body);
  paintLines(visible, mode);
  const stepOf = (text: string) => {
    const found = [...highlights].find(([, ranges]) => [...ranges].some((range) => range.toString() === text));
    return found && Number(found[0].split("-").at(-1));
  };
  /** Every painted piece of the text inside, in order, with its color. */
  const piecesOf = (selector: string) => {
    const inside = document.querySelector(selector) as Element;
    const pieces = [...highlights].flatMap(([name, ranges]) => [...ranges].map((range) => ({ range, step: Number(name.split("-").at(-1)) })));
    return pieces
      .filter(({ range }) => inside.contains(range.startContainer))
      .sort((one, other) => one.range.compareBoundaryPoints(Range.START_TO_START, other.range))
      .map(({ range, step }) => [range.toString(), step] as const);
  };
  return { highlights, visible, stepOf, piecesOf };
}
