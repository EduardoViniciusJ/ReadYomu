// Only for tests. jsdom has no layout: each run of text is a line of the page, from its top.
import type { PdfSettings } from "./PdfScroller";

export const LINE = 20;
/** One column at 100%, so the places are easy to work out. */
export const PLAIN: PdfSettings = { pdfFit: "zoom", pdfZoom: 100, pdfPages: "one", pdfFlow: "scroll", pdfTheme: "light", pdfKeepImages: true, clickToTurn: true };
const PAGE = { width: 600, height: 800 };

/** Pages with their text ready, as PdfPage and pdf.js leave them. */
export function pagesOf(...pages: string[][]): HTMLElement {
  const column = document.createElement("div");
  for (const [index, lines] of pages.entries()) {
    const page = document.createElement("div");
    page.setAttribute("data-page", String(index));
    const layer = document.createElement("div");
    layer.setAttribute("data-text-ready", "true");
    layer.innerHTML = linesHtml(lines);
    page.append(layer);
    column.append(page);
  }
  document.body.append(column);
  return column;
}

export const linesHtml = (lines: string[]) => lines.map((line) => `<span>${line}</span>`).join("<br>");

/** Gives a size to the pages and to the text; returns how to take it away. */
export function stubLayout(): () => void {
  const prototypes = [Range.prototype, Element.prototype] as const;
  const [rects, box] = [prototypes[0].getClientRects, prototypes[1].getBoundingClientRect];
  Range.prototype.getClientRects = function () {
    const span = this.startContainer.parentElement;
    const line = Array.from(span?.parentElement?.querySelectorAll("span") ?? []).indexOf(span as HTMLSpanElement);
    return [rectOf(this.startOffset, line * LINE, this.endOffset - this.startOffset, LINE)] as unknown as DOMRectList;
  };
  Element.prototype.getBoundingClientRect = () => rectOf(0, 0, PAGE.width, PAGE.height);
  return () => {
    Range.prototype.getClientRects = rects;
    Element.prototype.getBoundingClientRect = box;
  };
}

function rectOf(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
}
