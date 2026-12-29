import type { PdfPosition } from "./layout";

/** What this needs of pdf.js' viewport, the page as the file shows it. */
export interface PageFrame {
  width: number;
  height: number;
  convertToViewportPoint(x: number, y: number): unknown[];
}

const LEFT_IS_FIRST = ["XYZ", "FitR", "FitV", "FitBV"];
/** Which number is the height, for the names that have one. */
const TOP_AT: Record<string, number> = { XYZ: 1, FitR: 3, FitH: 0, FitBH: 0 };

const thousandths = (part: number) => Math.round(Math.min(Math.max(part, 0), 1) * 1000);
const numberOr = (value: unknown) => (typeof value === "number" ? value : null);

/** Where in its page a destination points: `name` says what the `numbers` are, in the points of the PDF. */
export function placeInPage(name: string, numbers: unknown[], frame: PageFrame): Omit<PdfPosition, "page"> {
  const left = LEFT_IS_FIRST.includes(name) ? numberOr(numbers[0]) : null;
  const top = numberOr(numbers[TOP_AT[name] ?? -1]);
  // It shows what is to the right of `left`: the very start of a right page is in that page.
  const [x, y] = frame.convertToViewportPoint(left === null ? 0 : left + 1, top ?? 0).map(Number);
  return {
    offset: top === null ? 0 : thousandths((y ?? 0) / frame.height),
    ...(left !== null && { x: thousandths((x ?? 0) / frame.width), isTarget: true }),
  };
}
