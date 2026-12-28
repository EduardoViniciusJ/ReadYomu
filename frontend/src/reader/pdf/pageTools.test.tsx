import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookNote, Highlight, HighlightPlace, PageRect, PdfPageView } from "../../contracts";
import { messages } from "../../i18n";
import { placeKey } from "../samePlace";
import { rangeAt } from "../textMatch";
import type { ImageArea, PdfDocument, PdfLink } from "./engine";
import type { PdfPosition, PdfStep } from "./layout";
import { type PdfNavigation, PdfScroller, type PdfSettings } from "./PdfScroller";
import { PLAIN_VIEW } from "./pieces";
import { PLAIN } from "./testPages";
import { lineAt, restoreSheets, stubSheets } from "./testSheets";

const t = messages("en");
/** A sheet with two pages of a book. */
const SHEET = { width: 1200, height: 800 };
const TEXT = [lineAt("left one", 0.05, 0.1), lineAt("left two", 0.05, 0.9), lineAt("right one", 0.6, 0.1), lineAt("right two", 0.6, 0.9)].join("<br>");
const SPLIT = { ...PLAIN_VIEW, splitPages: true };

beforeEach(() => {
  stubSheets({ width: 1400, height: 824 });
  // jsdom has <dialog>, but not showModal().
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  document.getSelection()?.removeAllRanges();
  restoreSheets();
  vi.unstubAllGlobals();
});

interface Shown {
  view?: PdfPageView;
  settings?: Partial<PdfSettings>;
  highlights?: Highlight[];
  notes?: BookNote[];
  images?: ImageArea[];
  links?: PdfLink[];
  page?: number;
}

async function open({ view = SPLIT, settings, highlights = [], notes = [], images = [], links = [], page = 0 }: Shown = {}) {
  const draw = vi.fn((_scale: number, _canvas: unknown, text: HTMLElement | null, ..._more: unknown[]) => {
    if (text) text.innerHTML = TEXT;
    return { done: Promise.resolve(), cancel: () => {} };
  });
  const doc: PdfDocument = { pageCount: 4, page: async () => ({ size: SHEET, draw, images: () => images, links: async () => links, release: () => {} }) };
  const loadEngine = async () => () => ({ promise: Promise.resolve(doc), destroy: async () => {} });
  const read = async () => ({ size: 0, bytes: new Uint8Array() });
  const initial = { page, offset: 0 };
  const listeners = { onSelection: vi.fn(), onAnnotation: vi.fn(), onHighlightMoved: vi.fn(), onPosition: vi.fn<(step: PdfStep, count: number) => void>(), onPageView: vi.fn() };
  let navigation = null as PdfNavigation | null;
  const onReady = (next: PdfNavigation) => (navigation = next);
  function Frame() {
    const [pageView, setPageView] = useState(view);
    listeners.onPageView.mockImplementation(setPageView);
    return (
      <PdfScroller
        read={read}
        loadEngine={loadEngine}
        initialPosition={initial}
        settings={{ ...PLAIN, ...settings }}
        onSettings={() => {}}
        pageView={pageView}
        onPage={() => {}}
        onReady={onReady}
        onError={() => {}}
        onExternalLink={() => {}}
        highlights={highlights}
        notes={notes}
        t={t}
        {...listeners}
      />
    );
  }
  render(<Frame />);
  await waitFor(() => expect(document.querySelector("[data-text-ready]")).not.toBeNull());
  return { ...listeners, draw, navigation: () => navigation as PdfNavigation };
}

const boxes = () => Array.from(document.querySelectorAll<HTMLElement>("[data-page]"));
const names = () => boxes().map(({ dataset }) => `${dataset.page}${dataset.half ?? ""}`);
const boxAt = (name: string) => boxes()[names().indexOf(name)] ?? expect.fail(`${name} is not on screen`);
const textAt = (name: string) => boxAt(name).querySelector<HTMLElement>("[data-text-ready]") ?? expect.fail(`${name} has no text`);

function select(from: HTMLElement, start: string, to: HTMLElement, end: string) {
  const [first, last] = [from.textContent?.indexOf(start) ?? 0, (to.textContent?.indexOf(end) ?? 0) + end.length];
  const [a, b] = [rangeAt(from, first, first + 1), rangeAt(to, last - 1, last)];
  act(() => document.getSelection()?.setBaseAndExtent(a.startContainer, a.startOffset, b.endContainer, b.endOffset));
  fireEvent(document, new Event("selectionchange"));
  fireEvent.keyUp(document, { key: "Shift" });
}

const saved = (place: HighlightPlace): Highlight => ({ ...place, id: "h1", color: "blue", note: null, orphan: false, source: "user", chapter: null, page: null, createdAt: 1, updatedAt: 1 });

/** From the bottom of the left page to the top of the right one. */
async function placeAcross(): Promise<HighlightPlace> {
  const { onSelection } = await open({ settings: { pdfZoom: 50 } });
  await waitFor(() => textAt("0second"));
  select(textAt("0first"), "left two", textAt("0second"), "right one");
  await waitFor(() => expect(onSelection).toHaveBeenCalled());
  return onSelection.mock.lastCall?.[0].place;
}

describe("a split sheet", () => {
  it("shows as two pages, the left one first, each with half of the drawing", async () => {
    await open();
    expect(names().slice(0, 3)).toEqual(["0first", "0second", "1first"]);
    expect(boxAt("0first").style.width).toBe("600px");
    const sheets = boxes().slice(0, 2).map((box) => box.querySelector<HTMLElement>("[data-sheet]")?.style);
    expect(sheets.map((style) => [style?.left, style?.width])).toEqual([["0px", "1200px"], ["-600px", "1200px"]]);
    expect(screen.getByRole("region", { name: "Page 1 (2/2)" })).toBe(boxAt("0second"));
  });

  it("is read one half after the other, and the place tells which one", async () => {
    const { navigation, onPosition } = await open({ settings: { pdfFlow: "pages" }, page: 1 });
    expect(names()).toEqual(["1first"]);
    act(() => navigation().step(1));
    expect(names()).toEqual(["1second"]);
    expect(navigation().position()).toEqual({ page: 1, offset: 0, x: 750 });
    act(() => navigation().flush());
    const [step] = onPosition.mock.lastCall ?? [];
    expect(step).toMatchObject({ start: { page: 1, offset: 0, x: 750 }, end: { page: 1, offset: 1000 }, progress: 0.375 });
    // A bookmark of this half is on screen; one of the other half is not.
    expect(step?.has?.({ page: 1, offset: 0, x: 750 })).toBe(true);
    expect(step?.has?.({ page: 1, offset: 0, x: 250 })).toBe(false);
    act(() => navigation().step(1));
    expect(names()).toEqual(["2first"]);
  });

  it("keeps the place when the splitting is turned off", async () => {
    const { navigation, onPageView } = await open({ page: 2 });
    act(() => navigation().goTo({ page: 2, offset: 300, x: 750 }));
    act(() => onPageView(PLAIN_VIEW));
    expect(names().every((name) => !name.includes("first"))).toBe(true);
    expect(navigation().position()).toEqual({ page: 2, offset: 300 });
  });

  it("makes one highlight of a selection from one half to the other, which holds with the sheet whole", async () => {
    const place = await placeAcross();
    expect(place.quote).toBe("left two right one");
    expect(place.anchor).toEqual({ parts: [{ page: 0, start: 8, end: 25, rects: [{ x: 0.05, y: 0.9, w: 0.3, h: 0.02 }, { x: 0.6, y: 0.1, w: 0.3, h: 0.02 }] }] });
    cleanup();
    for (const view of [SPLIT, PLAIN_VIEW, { ...PLAIN_VIEW, turn: 90 as const }]) {
      const { onHighlightMoved } = await open({ view, highlights: [saved(place)] });
      const lines = Array.from(boxes()[0]?.querySelector("[data-highlight]")?.children ?? [], (line) => (line as HTMLElement).style.top);
      expect(lines).toEqual(["90%", "10%"]);
      expect(onHighlightMoved).not.toHaveBeenCalled();
      cleanup();
    }
  });

  // The panel of the AI opens and the pages get another size: the selection asked about is still that one.
  it.each([
    ["split", SPLIT],
    ["turned", { ...PLAIN_VIEW, turn: 90 as const }],
    ["split and turned", { ...SPLIT, turn: 180 as const }],
  ])("tells the same selection in another size, and another one apart (%s)", async (_name, view) => {
    const keyOf = async (start: string, end: string, pdfZoom: number) => {
      const { onSelection } = await open({ view, settings: { pdfZoom } });
      const [name] = names();
      select(textAt(name ?? ""), start, textAt(name ?? ""), end);
      await waitFor(() => expect(onSelection).toHaveBeenCalled());
      const { place } = onSelection.mock.lastCall?.[0] ?? {};
      cleanup();
      return placeKey(place);
    };
    const asked = await keyOf("left two", "left two", 50);
    expect(await keyOf("left two", "left two", 120)).toBe(asked);
    expect(await keyOf("left one", "left one", 50)).not.toBe(asked);
  });

  it("copies the text once, though the browser has it in both halves", async () => {
    await open({ settings: { pdfZoom: 50 } });
    await waitFor(() => textAt("0second"));
    select(textAt("0first"), "left two", textAt("0second"), "right one");
    const setData = vi.fn();
    const event = Object.assign(new Event("copy", { cancelable: true }), { clipboardData: { setData } });
    fireEvent(document, event);
    expect(setData).toHaveBeenCalledExactlyOnceWith("text/plain", "left two right one");
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves an ordinary copy to the browser", async () => {
    await open();
    select(textAt("0first"), "left one", textAt("0first"), "left one");
    const event = Object.assign(new Event("copy", { cancelable: true }), { clipboardData: { setData: vi.fn() } });
    fireEvent(document, event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("shows a loose note in its half only, and one without it in the first", async () => {
    const note = (id: string, x?: number): BookNote => ({ id, segment: 0, offset: 500, anchor: { page: 0, y: 0.5, ...(x !== undefined && { x }) }, body: id, source: "user", chapter: null, page: null, createdAt: 0, updatedAt: 0 });
    const { onAnnotation } = await open({ notes: [note("old"), note("right", 0.75)] });
    const marks = (name: string) => Array.from(boxAt(name).querySelectorAll<HTMLElement>(":scope > button"));
    expect([marks("0first").length, marks("0second").length]).toEqual([1, 1]);
    expect(marks("0second")[0]?.style.top).toBe("400px");
    fireEvent.click(marks("0second")[0] as HTMLElement);
    expect(onAnnotation).toHaveBeenCalledWith(expect.objectContaining({ id: "right" }));
  });

  it("goes to the half with the result of a search, and lets the user go back", async () => {
    const set = vi.fn();
    vi.stubGlobal("CSS", { highlights: { set, delete: vi.fn() } });
    vi.stubGlobal("Highlight", class { constructor(readonly range: Range) {} });
    const { navigation } = await open({ settings: { pdfFlow: "pages" } });
    act(() => navigation().show(2, { match: "right two", occurrence: 0 }));
    await waitFor(() => expect(names()).toEqual(["2second"]));
    await waitFor(() => expect(set).toHaveBeenCalled());
    const { range } = set.mock.lastCall?.[1] as { range: Range };
    expect(range.startContainer.parentElement?.closest("[data-half]")).toBe(boxAt("2second"));
    act(() => navigation().step(-1));
    await waitFor(() => textAt("2first"));
    expect(names()).toEqual(["2first"]);
  });
});

describe("with what else the reader does", () => {
  const TURNED = { ...PLAIN_VIEW, turn: 90 as const };
  const UPSIDE_DOWN = { ...SPLIT, turn: 180 as const };
  /** "right two", at the bottom of the right page of the sheet. */
  const LINE = { x: 0.6, y: 0.9, w: 0.3, h: 0.02 };
  const onPage = (page: number) => saved({ segment: page, offset: 900, anchor: { parts: [{ page, start: 27, end: 36, rects: [LINE] }] }, quote: "right two", prefix: "", suffix: "" });
  const place = (page: number): PdfPosition => ({ page, offset: 900, x: 750 });

  it.each([
    ["split", SPLIT, "2second"],
    ["split and upside down", UPSIDE_DOWN, "2first"],
    ["turned", TURNED, "2"],
  ])("jumps to a highlight and blinks it where it is, with the sheet %s", async (_name, view, name) => {
    const { navigation, onPosition } = await open({ view, highlights: [onPage(2)] });
    act(() => navigation().showHighlight("h1", navigation().above(place(2), LINE)));
    await waitFor(() => expect(names()).toContain(name));
    const line = await waitFor(() => boxAt(name).querySelector("[data-flash]")?.firstElementChild ?? expect.fail("no blink"));
    const [at, box] = [line.getBoundingClientRect(), boxAt(name).getBoundingClientRect()];
    // Inside its half, and near the top of the screen.
    expect(at.left).toBeGreaterThanOrEqual(box.left);
    expect(at.right).toBeLessThanOrEqual(box.right);
    expect(at.top).toBeGreaterThan(0);
    expect(at.top).toBeLessThan((824 * 2) / 3);
    act(() => navigation().flush());
    const step = onPosition.mock.lastCall?.[0];
    expect(step?.has?.(place(2))).toBe(true);
    expect(step?.start.page).toBe(2);
  });

  it("shows only that half when turning pages", async () => {
    const { navigation } = await open({ settings: { pdfFlow: "pages" }, highlights: [onPage(2)] });
    act(() => navigation().showHighlight("h1", navigation().above(place(2), LINE)));
    expect(names()).toEqual(["2second"]);
    expect(boxAt("2second").querySelector("[data-flash]")).not.toBeNull();
  });

  it.each([
    ["whole", PLAIN_VIEW],
    ["split", SPLIT],
    ["split and upside down", UPSIDE_DOWN],
    ["turned", TURNED],
  ])("has a mark in the bar where the footer says, with the sheet %s", async (_name, view) => {
    const { navigation, onPosition } = await open({ view });
    for (const x of [250, 750]) {
      const there = { page: 1, offset: 300, x };
      act(() => navigation().goTo(there));
      act(() => navigation().flush());
      const [step, count] = onPosition.mock.lastCall ?? expect.fail("no position");
      const footer = step.progress ?? (step.start.page + step.start.offset / 1000) / count;
      expect(navigation().progressOf(there)).toBeCloseTo(footer, 10);
    }
  });

  it.each([
    ["split", SPLIT, { page: 1, offset: 300, x: 750 }, { x: 0.5, y: 0, w: 0.5, h: 1 }],
    ["split and upside down", UPSIDE_DOWN, { page: 1, offset: 300, x: 250 }, { x: 0, y: 0, w: 0.5, h: 1 }],
    ["cut", { ...PLAIN_VIEW, cropMargins: true, content: { odd: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, even: { x: 0.2, y: 0.1, w: 0.7, h: 0.8 } } }, { page: 1, offset: 300 }, { x: 0.2, y: 0.1, w: 0.7, h: 0.8 }],
  ] as const)("takes a photo of what is on screen, with the sheet %s, and comes back to it", async (_name, view, there, area) => {
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob(["photo"])));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ translate() {}, rotate() {}, drawImage() {}, getImageData: () => ({ data: [], width: 0, height: 0 }) } as never);
    const { navigation, draw } = await open({ view: view as PdfPageView, settings: { pdfFlow: "pages" } });
    act(() => navigation().goTo(there));
    const shown = names();
    const place = navigation().position();
    draw.mockClear();
    await act(() => navigation().photo());
    const photo = draw.mock.calls.find((call) => call.length > 4) ?? expect.fail("no photo of a part");
    expect(photo.slice(2)).toEqual([null, false, expect.objectContaining({ w: expect.closeTo(area.w), h: expect.closeTo(area.h) })]);
    expect(photo[4]).toMatchObject({ x: expect.closeTo(area.x), y: expect.closeTo(area.y) });
    act(() => navigation().goTo({ page: 3, offset: 0 }));
    expect(names()).not.toEqual(shown);
    act(() => navigation().goTo(place));
    expect(names()).toEqual(shown);
  });

  it("tells when the order of reading changes, though the place does not", async () => {
    const { navigation, onPosition, onPageView } = await open({ view: PLAIN_VIEW });
    expect(onPosition.mock.lastCall?.[0].order).toBeUndefined();
    act(() => onPageView(SPLIT));
    act(() => navigation().flush());
    const order = onPosition.mock.lastCall?.[0].order ?? expect.fail("no order");
    // The whole left page comes before the right one.
    expect(order({ page: 0, offset: 900, x: 250 })).toBeLessThan(order({ page: 0, offset: 100, x: 750 }));
    act(() => onPageView(PLAIN_VIEW));
    act(() => navigation().flush());
    expect(onPosition.mock.lastCall?.[0].order).toBeUndefined();
  });

  it.each([
    ["turned", TURNED, "0"],
    ["split", SPLIT, "0second"],
    ["cut", { ...PLAIN_VIEW, cropMargins: true, content: { odd: { x: 0.04, y: 0.08, w: 0.9, h: 0.86 }, even: { x: 0, y: 0, w: 1, h: 1 } } }, "0"],
    ["split and upside down", UPSIDE_DOWN, "0first"],
  ])("finds the passage of the AI in the original page, and paints it on the text, with the sheet %s", async (_name, view, name) => {
    const { navigation } = await open({ view });
    const passage = { requestId: "r", bookId: "b", waitMs: 1000, parts: [{ segment: 0, start: 0, end: 9, text: "right two" }], prefix: "", suffix: "" };
    const found = (await navigation().locate?.(passage)) as HighlightPlace;
    expect(found).toMatchObject({ segment: 0, offset: 900, quote: "right two" });
    const [rect] = "parts" in found.anchor ? (found.anchor.parts[0]?.rects ?? []) : [];
    for (const side of ["x", "y", "w", "h"] as const) expect(rect?.[side]).toBeCloseTo(LINE[side], 4);
    cleanup();
    await open({ view, highlights: [saved(found)], settings: { pdfZoom: 50 } });
    const text = await waitFor(() => textAt(name));
    const painted = boxAt(name).querySelector("[data-highlight]")?.firstElementChild?.getBoundingClientRect();
    const start = text.textContent?.indexOf("right two") ?? 0;
    const written = rangeAt(text, start, start + 9).getBoundingClientRect();
    expect([painted?.left, painted?.top].map((side) => Math.round(side ?? -1))).toEqual([written.left, written.top].map(Math.round));
  });

  it("previews a link from its place in the half, and closes when the pages change", async () => {
    const target = vi.fn(async () => ({ page: 3, offset: 0 }));
    const { onPageView, navigation } = await open({ links: [{ area: { left: 0.6, top: 0.5, width: 0.1, height: 0.02 }, target }], settings: { pdfFlow: "pages" } });
    act(() => navigation().step(1));
    const link = await waitFor(() => within(boxAt("0second")).getByRole("button", { name: t.link }));
    const [at, box] = [link.getBoundingClientRect(), boxAt("0second").getBoundingClientRect()];
    expect([Math.round(at.left - box.left), Math.round(at.top - box.top)]).toEqual([120, 400]);
    fireEvent.mouseEnter(link);
    expect(await screen.findByRole("dialog", { name: t.linkPreview })).toBeTruthy();
    expect(await screen.findByRole("img", { name: `${t.page} 4` })).toBeTruthy();
    act(() => onPageView({ ...SPLIT, pageTurns: [{ page: 3, turn: 90 }] }));
    expect(screen.queryByRole("dialog", { name: t.linkPreview })).toBeNull();
  });
});

describe("a turned page", () => {
  const TURNED = { ...PLAIN_VIEW, turn: 90 as const };

  it("goes on its side, with its text", async () => {
    await open({ view: TURNED });
    const [box] = boxes();
    expect([box?.style.width, box?.style.height]).toEqual(["800px", "1200px"]);
    const sheet = box?.querySelector<HTMLElement>("[data-sheet]");
    expect([sheet?.style.width, sheet?.style.height, sheet?.style.transform]).toEqual(["1200px", "800px", "rotate(90deg)"]);
    expect(sheet?.contains(textAt("0"))).toBe(true);
  });

  it("keeps a new highlight where the text is in the upright page, line by line", async () => {
    const { onSelection } = await open({ view: TURNED });
    select(textAt("0"), "left one", textAt("0"), "left two");
    await waitFor(() => expect(onSelection).toHaveBeenCalled());
    const { place } = onSelection.mock.lastCall?.[0];
    expect(place.offset).toBe(100);
    expect(place.anchor.parts[0].rects).toEqual([{ x: 0.05, y: 0.1, w: 0.3, h: 0.02 }, { x: 0.05, y: 0.9, w: 0.3, h: 0.02 }]);
  });

  it("opens a highlight with a click where it is now", async () => {
    const parts = [{ page: 0, start: 0, end: 8, rects: [{ x: 0.05, y: 0.1, w: 0.3, h: 0.02 }] }];
    const highlight = saved({ segment: 0, offset: 100, anchor: { parts }, quote: "left one", prefix: "", suffix: "" });
    const { onAnnotation } = await open({ view: TURNED, highlights: [highlight] });
    const { left, top, width, height } = boxAt("0").getBoundingClientRect();
    // Upright it is at the top left; turned, at the top right.
    fireEvent.click(textAt("0"), { clientX: left + 0.11 * width, clientY: top + 0.2 * height });
    expect(onAnnotation).not.toHaveBeenCalled();
    fireEvent.click(textAt("0"), { clientX: left + 0.89 * width, clientY: top + 0.2 * height });
    expect(onAnnotation).toHaveBeenCalledWith(expect.objectContaining({ id: "h1" }));
  });
});

describe("the menu of the pages", () => {
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("changes each adjustment on its own", async () => {
    const { onPageView } = await open({ view: PLAIN_VIEW, page: 1 });
    press(t.arrangePages);
    fireEvent.click(screen.getByLabelText(t.splitPages));
    expect(onPageView).toHaveBeenLastCalledWith(SPLIT);
    press(`${t.turnThisPage} ${t.turnRight}`);
    expect(onPageView).toHaveBeenLastCalledWith({ ...SPLIT, pageTurns: [{ page: 1, turn: 90 }] });
    press(`${t.turnAllPages} ${t.turnRight}`);
    expect(onPageView).toHaveBeenLastCalledWith({ ...SPLIT, turn: 180, pageTurns: [] });
  });

  it("puts one page after the other while the sheets are split, whatever the setting", async () => {
    await open({ settings: { pdfPages: "two", pdfZoom: 50 } });
    expect(boxAt("0second").style.top).not.toBe(boxAt("1first").style.top);
  });
});

describe("cutting the margins", () => {
  /** Drawings with ink in the middle, the same in every page. */
  function stubDrawings(ink: { left: number; top: number; right: number; bottom: number } | null) {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({
      drawImage: () => {},
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4).fill(255);
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const [across, down] = [x / width, y / height];
            if (ink && across >= ink.left && across < ink.right && down >= ink.top && down < ink.bottom) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
          }
        return { data, width, height };
      },
    })) as never);
  }

  it("measures them once, saves them and shows the pages without them", async () => {
    stubDrawings({ left: 0.2, top: 0.1, right: 0.7, bottom: 0.9 });
    const { onPageView } = await open({ view: { ...PLAIN_VIEW, cropMargins: true } });
    await waitFor(() => expect(onPageView).toHaveBeenCalledOnce());
    const { content } = onPageView.mock.lastCall?.[0] as PdfPageView;
    expect(content?.odd.x).toBeCloseTo(0.19, 2);
    expect(content?.odd.w).toBeCloseTo(0.52, 2);
    expect(content?.even).toEqual(content?.odd);
    expect(Number.parseFloat(boxAt("0").style.width)).toBeCloseTo(0.52 * 1200, 0);
    await act(async () => {});
    expect(onPageView).toHaveBeenCalledOnce();
  });

  it("says so when there are none to be found, and cuts nothing", async () => {
    stubDrawings(null);
    const { onPageView } = await open({ view: { ...PLAIN_VIEW, cropMargins: true } });
    fireEvent.click(screen.getByRole("button", { name: t.arrangePages }));
    expect(await screen.findByText(t.noMargins)).toBeTruthy();
    expect(onPageView).not.toHaveBeenCalled();
    expect(boxAt("0").style.width).toBe("1200px");
  });
});

describe("enlarging", () => {
  const figure: ImageArea = [[0.1, 0.2], [0.1, 0.6], [0.5, 0.2]];
  const roundedArea = (area: unknown) => {
    const { x, y, w, h } = area as PageRect;
    return [x, y, w, h].map((side) => Number(side.toFixed(3)));
  };
  const dialog = () => screen.queryByRole("dialog", { name: t.enlarged });

  it("opens a figure with a click on it, over the text, and closes", async () => {
    const { draw } = await open({ view: PLAIN_VIEW, images: [figure], settings: { pdfFlow: "pages" } });
    await screen.findAllByRole("button", { name: t.enlargeFigure });
    const { left, top, width, height } = boxAt("0").getBoundingClientRect();
    fireEvent.click(textAt("0"), { clientX: left + 0.8 * width, clientY: top + 0.8 * height });
    expect(dialog()).toBeNull();
    fireEvent.click(textAt("0"), { clientX: left + 0.3 * width, clientY: top + 0.3 * height });
    expect(dialog()).not.toBeNull();
    await waitFor(() => expect(draw.mock.lastCall?.[4]).toBeDefined());
    expect(roundedArea(draw.mock.lastCall?.[4])).toEqual([0.1, 0.2, 0.4, 0.4]);
    fireEvent(dialog() as HTMLElement, new Event("close"));
    expect(dialog()).toBeNull();
  });

  it("zooms with the buttons and the keys, between the whole of it and 8 times", async () => {
    await open({ view: PLAIN_VIEW, images: [figure] });
    fireEvent.click((await screen.findAllByRole("button", { name: t.enlargeFigure }))[0] as HTMLElement);
    const box = dialog() as HTMLElement;
    const zoomed = () => Array.from(box.querySelectorAll("span"), (span) => span.textContent).join();
    await waitFor(() => expect(box.querySelector("[role=img]")).not.toBeNull());
    fireEvent.keyDown(box, { key: "-" });
    expect(zoomed()).toBe("100%");
    fireEvent.keyDown(box, { key: "+" });
    expect(zoomed()).toBe("125%");
    for (let time = 0; time < 20; time++) fireEvent.keyDown(box, { key: "+" });
    expect(zoomed()).toBe("800%");
    fireEvent.keyDown(box, { key: "0" });
    expect(zoomed()).toBe("100%");
  });

  it("opens the area the user drags, in the original page also when it is turned", async () => {
    const { draw, onSelection } = await open({ view: { ...PLAIN_VIEW, turn: 90 } });
    fireEvent.click(screen.getByRole("button", { name: t.enlargeArea }));
    const picker = boxAt("0").querySelector("[data-area-picker]") as HTMLElement;
    const { left, top, width, height } = boxAt("0").getBoundingClientRect();
    const point = (x: number, y: number) => new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: left + x * width, clientY: top + y * height });
    const send = (type: string, x: number, y: number) => fireEvent(picker, new MouseEvent(type, { ...point(x, y), bubbles: true, clientX: left + x * width, clientY: top + y * height }));
    send("pointerdown", 0.1, 0.2);
    send("pointermove", 0.5, 0.4);
    send("pointerup", 0.5, 0.4);
    expect(dialog()).not.toBeNull();
    expect(boxAt("0").querySelector("[data-area-picker]")).toBeNull();
    await waitFor(() => expect(draw.mock.lastCall?.[4]).toBeDefined());
    expect(roundedArea(draw.mock.lastCall?.[4])).toEqual([0.2, 0.5, 0.2, 0.4]);
    expect(onSelection).not.toHaveBeenCalled();
  });

  it("gives up with Esc, which does nothing else", async () => {
    await open();
    const elsewhere = vi.fn();
    document.addEventListener("keydown", elsewhere);
    fireEvent.click(screen.getByRole("button", { name: t.enlargeArea }));
    expect(document.querySelector("[data-area-picker]")).not.toBeNull();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(document.querySelector("[data-area-picker]")).toBeNull();
    expect(elsewhere).not.toHaveBeenCalled();
    document.removeEventListener("keydown", elsewhere);
  });
});
