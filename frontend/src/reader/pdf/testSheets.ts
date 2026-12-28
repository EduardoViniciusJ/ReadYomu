// Only for tests of split and turned pages. jsdom has no layout, so the boxes come from the
// styles the reader gives them, and each `<span data-at="x,y,w,h">` says where it is in the
// upright page.
import { vi } from "vitest";
import type { PageRect, PageTurn } from "../../contracts";
import { turnRect } from "./pieces";

export const lineAt = (text: string, x: number, y: number, w = 0.3, h = 0.02) => `<span data-at="${x},${y},${w},${h}">${text}</span>`;

const boxOf = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;
const px = (value: string) => Number.parseFloat(value) || 0;

function pageBox(page: HTMLElement): DOMRect {
  const scrolled = page.parentElement?.parentElement?.scrollTop ?? 0;
  const { left, top, width, height } = page.style;
  return boxOf(px(left), px(top) - scrolled, px(width), px(height));
}

function sheetBox(sheet: HTMLElement): DOMRect {
  const page = pageBox(sheet.parentElement as HTMLElement);
  const { left, top, width, height } = sheet.style;
  if (!width) return page;
  const middle = { x: page.left + px(left) + px(width) / 2, y: page.top + px(top) + px(height) / 2 };
  const isSideways = Number(sheet.dataset.sheet) % 180 !== 0;
  const [across, down] = isSideways ? [px(height), px(width)] : [px(width), px(height)];
  return boxOf(middle.x - across / 2, middle.y - down / 2, across, down);
}

function inSheet(sheet: HTMLElement, rect: PageRect): DOMRect {
  const box = sheetBox(sheet);
  const { x, y, w, h } = turnRect(Number(sheet.dataset.sheet) as PageTurn, rect);
  return boxOf(box.left + x * box.width, box.top + y * box.height, w * box.width, h * box.height);
}

const fraction = (value: string) => px(value) / 100;

export function stubSheets(size: { width: number; height: number }) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(size.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(size.height);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const element = this as HTMLElement;
    if (element.dataset.page) return pageBox(element);
    if (element.dataset.sheet) return sheetBox(element);
    if (element.dataset.areaPicker) return pageBox(element.parentElement as HTMLElement);
    const sheet = element.closest<HTMLElement>("[data-sheet]");
    const { left, top, width, height } = element.style;
    if (sheet && width.endsWith("%")) return inSheet(sheet, { x: fraction(left), y: fraction(top), w: fraction(width), h: fraction(height) });
    return boxOf(0, 0, size.width, size.height);
  });
  // The whole line, also of a few letters of it.
  const rects = function (this: Range) {
    const span = this.startContainer.parentElement?.closest<HTMLElement>("[data-at]");
    const sheet = span?.closest<HTMLElement>("[data-sheet]");
    const [x = 0, y = 0, w = 0, h = 0] = (span?.dataset.at ?? "").split(",").map(Number);
    if (sheet) return [inSheet(sheet, { x, y, w, h })] as unknown as DOMRectList;
    // Out of sight, to look for a passage: the page alone, upright.
    const page = span?.closest<HTMLElement>("[data-page]");
    const box = page && pageBox(page);
    return (box ? [boxOf(box.left + x * box.width, box.top + y * box.height, w * box.width, h * box.height)] : []) as unknown as DOMRectList;
  };
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    return [this.getBoundingClientRect()] as unknown as DOMRectList;
  });
  Object.assign(Range.prototype, {
    getClientRects: rects,
    getBoundingClientRect(this: Range) {
      return rects.call(this)[0] ?? boxOf(0, 0, 0, 0);
    },
  });
}

export function restoreSheets() {
  vi.restoreAllMocks();
  for (const name of ["getClientRects", "getBoundingClientRect"]) Reflect.deleteProperty(Range.prototype, name);
}
