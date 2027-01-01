// The text of a scanned page, in the shape pdf.js gives to its text layer.
import type { OcrPage } from "../../contracts";

/** What is used of the viewport of pdf.js. */
export interface OcrViewport {
  width: number;
  height: number;
  /** From the page on screen to the units of the PDF, which count up and are never turned. */
  convertToPdfPoint(x: number, y: number): number[];
}

export interface OcrTextItem {
  str: string;
  dir: string;
  transform: number[];
  width: number;
  height: number;
  fontName: string;
  hasEOL: boolean;
}

export interface OcrTextContent {
  items: OcrTextItem[];
  styles: Record<string, { ascent: number; descent: number; vertical: boolean; fontFamily: string }>;
  lang: string | null;
}

const FONT = "ocr";
export const OCR_FONT = "sans-serif";
/** How much of the height of a line is over the line the letters stand on. */
const ASCENT = 0.8;

/** Each word where it is seen, and the space after it as wide as the gap. */
export function ocrTextContent(page: OcrPage, viewport: OcrViewport): OcrTextContent {
  const angle = (page.angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const inPdf = (x: number, y: number) => viewport.convertToPdfPoint((x / page.width) * viewport.width, (y / page.height) * viewport.height) as [number, number];
  /** `x` and `y` are the top left of the text, as someone reading the line sees it. */
  const item = (str: string, x: number, y: number, w: number, h: number): OcrTextItem => {
    const [left, base] = [x - sin * h * ASCENT, y + cos * h * ASCENT];
    const [startX, startY] = inPdf(left, base);
    const [endX, endY] = inPdf(left + cos * w, base + sin * w);
    const [alongX, alongY] = inPdf(left + cos * h, base + sin * h);
    const [upX, upY] = inPdf(left + sin * h, base - cos * h);
    return {
      str,
      dir: "ltr",
      transform: [alongX - startX, alongY - startY, upX - startX, upY - startY, startX, startY],
      width: Math.hypot(endX - startX, endY - startY),
      height: Math.hypot(upX - startX, upY - startY),
      fontName: FONT,
      hasEOL: false,
    };
  };
  const items = page.lines.flatMap((line) => {
    const found = line.flatMap(({ text, space, x, y, w, h }, at) => {
      const word = item(text, x, y, w, h);
      const next = line[at + 1];
      if (!space || !next) return [word];
      const gap = Math.max((next.x - x) * cos + (next.y - y) * sin - w, 0);
      return [word, item(" ", x + cos * w, y + sin * w, gap, h)];
    });
    const last = found.at(-1);
    if (last) last.hasEOL = true;
    return found;
  });
  return { items, styles: { [FONT]: { ascent: ASCENT, descent: ASCENT - 1, vertical: false, fontFamily: OCR_FONT } }, lang: null };
}

/**
 * pdf.js makes each text as wide as it is in the page, but not the ones of a single character:
 * a selected space would go over the words beside it. `spans` are the ones of `items`, in order.
 */
export function fitSingles(spans: HTMLElement[], items: OcrTextItem[], widthOf: (text: string, size: number) => number) {
  for (const [at, { str, width, height }] of items.entries()) {
    const natural = str.length === 1 ? widthOf(str, height) : 0;
    if (natural > 0) spans[at]?.style.setProperty("--scale-x", String(width / natural));
  }
}
