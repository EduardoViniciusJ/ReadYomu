import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "../../i18n";
import type { ImageArea, PdfDocument } from "./engine";
import { type PdfNavigation, PdfScroller, type PdfSettings } from "./PdfScroller";
import { RESIZE_DELAY } from "./useViewport";

const t = messages("en");
const PAGE = { width: 600, height: 800 };
const DEFAULTS: PdfSettings = { pdfFit: "page", pdfZoom: 100, pdfPages: "auto", pdfFlow: "scroll", pdfTheme: "light", pdfKeepImages: true, clickToTurn: true };

let size = { width: 700, height: 824 };
let resized: () => void = () => {};

beforeEach(() => {
  size = { width: 700, height: 824 };
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => size.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => size.height);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, size.width, size.height));
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) {
      resized = callback;
    }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function show(start: Partial<PdfSettings> = {}, { page = 0, images = [] as ImageArea[] } = {}) {
  const draw = vi.fn((..._args: unknown[]) => ({ done: Promise.resolve(), cancel: () => {} }));
  const doc: PdfDocument = {
    pageCount: 20,
    page: async () => ({ size: PAGE, draw, images: () => images, links: async () => [], release: () => {} }),
  };
  const onPosition = vi.fn();
  const saved = vi.fn();
  const onMoved = vi.fn();
  const seen = { navigation: null as PdfNavigation | null };
  const read = async () => ({ size: 0, bytes: new Uint8Array() });
  const loadEngine = async () => () => ({ promise: Promise.resolve(doc), destroy: async () => {} });
  const listeners = { onPage: () => {}, onError: () => {}, onExternalLink: () => {}, onSelection: () => {}, onAnnotation: () => {}, onHighlightMoved: () => {}, onMoved };
  const onReady = (next: PdfNavigation) => (seen.navigation = next);
  const initial = { page, offset: 0 };
  function Frame() {
    const [settings, setSettings] = useState({ ...DEFAULTS, ...start });
    const change = (next: Partial<PdfSettings>) => {
      saved(next);
      setSettings((current) => ({ ...current, ...next }));
    };
    return <PdfScroller read={read} loadEngine={loadEngine} initialPosition={initial} settings={settings} onSettings={change} onPosition={onPosition} onReady={onReady} highlights={[]} notes={[]} t={t} {...listeners} />;
  }
  render(<Frame />);
  await waitFor(() => expect(pages().length).toBeGreaterThan(0));
  await act(async () => {});
  return { draw, onPosition, saved, onMoved, scroller: screen.getByLabelText(t.pdfPages), navigation: () => seen.navigation as PdfNavigation };
}

const pages = () => [...document.querySelectorAll<HTMLElement>("[data-page]")];
const numbers = () => pages().map((page) => Number(page.dataset.page));
const box = (page: number) => {
  const style = pages().find(({ dataset }) => dataset.page === String(page))?.style;
  return { width: Number.parseFloat(style?.width ?? ""), height: Number.parseFloat(style?.height ?? ""), left: Number.parseFloat(style?.left ?? "") };
};
function resize(width: number, height = size.height) {
  size = { width, height };
  act(() => resized());
}

describe("the PDF in the window", () => {
  it("opens with the whole page on screen, and fills the width when asked", async () => {
    const { saved } = await show();
    expect(box(0).height).toBeCloseTo(800);
    expect(screen.getByRole("button", { name: t.fitPage }).getAttribute("aria-pressed")).toBe("true");
    resize(500);
    expect(box(0).width).toBeCloseTo(500 - 24);
    resize(1100, 500);
    fireEvent.click(screen.getByRole("button", { name: t.fitWidth }));
    expect(saved).toHaveBeenLastCalledWith({ pdfFit: "width" });
    // Two pages would be too small to read, filling this width.
    expect(box(0).width).toBeCloseTo(1076);
  });

  it("zooms from the size on screen, and Ctrl 0 shows the whole page again", async () => {
    const { scroller, saved } = await show();
    resize(700, 424);
    expect(screen.getByRole("button", { name: `${t.zoomReset} (50%)` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.zoomIn }));
    expect(saved).toHaveBeenLastCalledWith({ pdfFit: "zoom", pdfZoom: 67 });
    fireEvent.keyDown(scroller, { key: "0", ctrlKey: true });
    expect(saved).toHaveBeenLastCalledWith({ pdfFit: "page" });
    expect(box(0).height).toBeCloseTo(400);
  });

  it("shows two pages side by side in a wide window and one in a narrow one, in the same place", async () => {
    const { navigation } = await show({}, { page: 5 });
    expect(box(5).left).toBe(0);
    expect(box(6).left).toBe(0);
    resize(1300);
    expect(box(5).left).toBe(0);
    expect(box(6).left).toBeCloseTo(600);
    expect(navigation().position()).toEqual({ page: 5, offset: 0 });
    act(() => navigation().step(1));
    expect(navigation().position().page).toBe(7);
    resize(700);
    expect(navigation().position().page).toBe(7);
    act(() => navigation().step(1));
    expect(navigation().position().page).toBe(8);
  });

  it("draws no line around two pages side by side, and one around a page alone", async () => {
    await show({ pdfPages: "two" }, { page: 5 });
    const outlined = () => pages().map((page) => page.classList.contains("outline"));
    expect(new Set(outlined())).toEqual(new Set([false]));
    cleanup();
    await show({ pdfPages: "one" }, { page: 5 });
    expect(new Set(outlined())).toEqual(new Set([true]));
  });

  it("covers the middle of a pair, where half a pixel would show the background", async () => {
    await show({ pdfPages: "two" }, { page: 5 });
    const covers = Object.fromEntries(pages().map((page) => [page.dataset.page, page.classList.contains("-ml-px")]));
    expect(covers).toMatchObject({ 5: false, 6: true });
  });

  it("draws the pages again only when the window stops", async () => {
    const { draw } = await show();
    vi.useFakeTimers();
    draw.mockClear();
    for (const width of [600, 550, 500]) resize(width);
    expect(box(0).width).toBeCloseTo(476);
    expect(draw).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(RESIZE_DELAY));
    expect(draw.mock.calls.map(([scale]) => scale)).toContain(476 / 600);
  });
});

describe("one screen at a time", () => {
  it("has only the pages of the screen, turns them and tells the place", async () => {
    const { navigation, onPosition } = await show({ pdfFlow: "pages" }, { page: 3 });
    expect(numbers()).toEqual([3]);
    vi.useFakeTimers();
    act(() => navigation().step(1));
    expect(numbers()).toEqual([4]);
    act(() => vi.runAllTimers());
    expect(onPosition).toHaveBeenLastCalledWith({ start: { page: 4, offset: 0 }, end: { page: 4, offset: 1000 }, arrivedBy: "reading" }, 20);
    act(() => navigation().goTo({ page: 12, offset: 0 }));
    expect(numbers()).toEqual([12]);
    act(() => vi.runAllTimers());
    expect(onPosition).toHaveBeenLastCalledWith(expect.objectContaining({ start: { page: 12, offset: 0 }, arrivedBy: "jump" }), 20);
    act(() => navigation().goTo({ page: 19, offset: 0 }));
    act(() => navigation().step(1));
    expect(numbers()).toEqual([19]);
  });

  it("turns with the wheel and the keyboard at the ends of the page, one page per movement", async () => {
    const { scroller } = await show({ pdfFlow: "pages" });
    fireEvent.wheel(scroller, { deltaY: 100 });
    fireEvent.wheel(scroller, { deltaY: 100 });
    expect(numbers()).toEqual([1]);
    fireEvent.keyDown(scroller, { key: "PageDown" });
    expect(numbers()).toEqual([2]);
    fireEvent.keyDown(scroller, { key: "PageUp" });
    expect(numbers()).toEqual([1]);
    // The page is taller than the screen: it scrolls first.
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(2000);
    fireEvent.keyDown(scroller, { key: "PageDown" });
    expect(numbers()).toEqual([1]);
  });

  it("turns with a click on the sides, unless it is off or the book scrolls", async () => {
    const { scroller } = await show({ pdfFlow: "pages" }, { page: 4 });
    fireEvent.click(scroller, { clientX: 690, clientY: 300 });
    expect(numbers()).toEqual([5]);
    fireEvent.click(scroller, { clientX: 350, clientY: 300 });
    expect(numbers()).toEqual([5]);
    fireEvent.click(scroller, { clientX: 10, clientY: 300 });
    expect(numbers()).toEqual([4]);
    cleanup();
    const off = await show({ pdfFlow: "pages", clickToTurn: false }, { page: 4 });
    fireEvent.click(off.scroller, { clientX: 690, clientY: 300 });
    expect(numbers()).toEqual([4]);
    cleanup();
    const scrolling = await show({}, { page: 4 });
    fireEvent.click(scrolling.scroller, { clientX: 690, clientY: 300 });
    expect(scrolling.navigation().position().page).toBe(4);
  });
});

describe("reading aloud", () => {
  it("is told when the user turns the page by hand, not when the reading does", async () => {
    const { scroller, navigation, onMoved } = await show({ pdfFlow: "pages" }, { page: 4 });
    act(() => navigation().pages.readTo(5));
    expect(numbers()).toEqual([5]);
    expect(onMoved).not.toHaveBeenCalled();
    fireEvent.click(scroller, { clientX: 690, clientY: 300 });
    expect(numbers()).toEqual([6]);
    expect(onMoved).toHaveBeenCalledOnce();
  });
});

describe("a dark PDF", () => {
  const image: ImageArea = [[0.1, 0.1], [0.1, 0.5], [0.4, 0.1]];
  const context = { beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), clip: vi.fn(), drawImage: vi.fn() };
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as RenderingContext);
    Object.values(context).forEach((one) => one.mockClear());
  });
  const canvases = () => [...(pages()[0]?.querySelectorAll("canvas") ?? [])];

  it("inverts the drawing and lays the images over it with their own colors", async () => {
    const { draw, scroller } = await show({ pdfTheme: "dark" }, { images: [image] });
    expect(scroller.dataset.pageTheme).toBe("dark");
    expect(canvases().map((canvas) => canvas.classList.contains("pdf-inverted"))).toEqual([true, false]);
    expect(draw).toHaveBeenCalledWith(expect.any(Number), expect.any(HTMLCanvasElement), null, true);
    expect(context.drawImage).toHaveBeenCalledWith(canvases()[0], 0, 0);
    expect(context.clip).toHaveBeenCalled();
  });

  it("inverts the images too when asked, and nothing at all in the light theme", async () => {
    await show({ pdfTheme: "dark", pdfKeepImages: false }, { images: [image] });
    expect(canvases()).toHaveLength(1);
    cleanup();
    const { scroller } = await show({}, { images: [image] });
    expect(scroller.dataset.pageTheme).toBeUndefined();
    expect(canvases().map((canvas) => canvas.classList.contains("pdf-inverted"))).toEqual([false]);
    expect(context.drawImage).not.toHaveBeenCalled();
  });
});
