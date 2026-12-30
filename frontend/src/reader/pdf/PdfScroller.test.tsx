import { LEAVE_DELAY_MS, PREVIEW_DELAY_MS } from "../useHoverPreview";
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Highlight } from "../../contracts";
import { messages } from "../../i18n";
import { FLASH_MS } from "../highlightNav/flash";
import { UiScaleContext } from "../uiScale";
import type { OpenPdf, PdfDocument, PdfLink } from "./engine";
import { buildLayout, type PdfPosition, scrollTopFor } from "./layout";
import { type PdfNavigation, PdfScroller, type PdfScrollerProps, type PdfSettings } from "./PdfScroller";
import { REST_MS } from "../translate/watchText";
import { PLAIN } from "./testPages";
import { POSITION_DELAY } from "./usePositionReport";

const t = messages("en");
const NO_ANNOTATIONS = { highlights: [], notes: [], onSelection: () => {}, onAnnotation: () => {}, onHighlightMoved: () => {} };
const SIZE = { width: 600, height: 800 };

// jsdom has no layout: the scroller is a 600 px tall box.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** A PDF of `pageCount` pages of 600 x 800 that records what the view asks of it. */
function fakePdf(pageCount = 1000, links: Record<number, PdfLink[]> = {}, size = SIZE) {
  const drawn: { index: number; canvas: boolean; text: boolean }[] = [];
  const released: number[] = [];
  const doc: PdfDocument = {
    pageCount,
    page: async (index) => ({
      size,
      draw: (_scale, canvas, text) => {
        drawn.push({ index, canvas: canvas !== null, text: text !== null });
        return { done: Promise.resolve(), cancel: () => {} };
      },
      links: async () => links[index] ?? [],
      release: () => released.push(index),
    }),
  };
  const destroy = vi.fn(async () => {});
  const open = vi.fn<OpenPdf>(() => ({ promise: Promise.resolve(doc), destroy }));
  return { open, destroy, drawn, released, loadEngine: async () => open };
}

type ShownProps = Omit<PdfScrollerProps, "settings" | "onSettings"> & { start?: Partial<PdfSettings> };

/** Keeps the settings, as the reader frame does. */
function Zoomable({ start, ...props }: ShownProps) {
  const [settings, setSettings] = useState({ ...PLAIN, ...start });
  return <PdfScroller {...props} settings={settings} onSettings={(next) => setSettings((current) => ({ ...current, ...next }))} />;
}

async function show(props: Partial<ShownProps> = {}, pdf = fakePdf(), uiScale = 100) {
  const onPosition = vi.fn();
  const onError = vi.fn();
  const onExternalLink = vi.fn();
  let navigation: PdfNavigation | null = null;
  const view = render(
    <Zoomable
      read={async () => ({ size: 0, bytes: new Uint8Array() })}
      initialPosition={null}
      onPosition={onPosition}
      onPage={() => {}}
      onReady={(next) => (navigation = next)}
      onError={onError}
      onExternalLink={onExternalLink}
      t={t}
      loadEngine={pdf.loadEngine}
      {...NO_ANNOTATIONS}
      {...props}
    />,
    { wrapper: ({ children }) => <UiScaleContext value={uiScale}>{children}</UiScaleContext> },
  );
  await screen.findByRole("toolbar");
  await waitFor(() => expect(document.querySelector("[data-page]")).not.toBeNull());
  const scroller = screen.getByLabelText(t.pdfPages);
  return { ...view, pdf, scroller, onPosition, onError, onExternalLink, navigation: () => navigation as unknown as PdfNavigation };
}

const pagesOnScreen = () => [...document.querySelectorAll("[data-page]")].map((page) => Number(page.getAttribute("data-page")));
const pagesWithText = () =>
  [...document.querySelectorAll("[data-text-layer]")].map((layer) => Number(layer.closest("[data-page]")?.getAttribute("data-page")));
const top = (position: PdfPosition, scale = 1, count = 1000) =>
  scrollTopFor(buildLayout(Array.from({ length: count }, () => SIZE), scale), position);

const at = (start: PdfPosition, arrivedBy = "reading") => expect.objectContaining({ start, arrivedBy });

function scrollTo(scroller: HTMLElement, position: PdfPosition) {
  scroller.scrollTop = top(position);
  fireEvent.scroll(scroller);
}

describe("PdfScroller", () => {
  it("draws only the pages near the screen, and the text layer only on the visible ones", async () => {
    const { scroller } = await show();
    expect(pagesOnScreen()).toEqual([0, 1, 2]);
    expect(pagesWithText()).toEqual([0]);
    // The other 997 pages are only empty space of the same height.
    expect((scroller.firstElementChild as HTMLElement).style.height).toBe(`${12 + 1000 * 812}px`);
  });

  it("swaps the pages while scrolling and frees the ones that leave", async () => {
    const { scroller, pdf } = await show();
    act(() => scrollTo(scroller, { page: 500, offset: 0 }));
    await screen.findByRole("region", { name: "Page 501" });
    expect(pagesOnScreen()).toEqual([498, 499, 500, 501, 502]);
    expect(pagesWithText()).toEqual([500]);
    await waitFor(() => expect(pdf.released).toEqual(expect.arrayContaining([0, 1, 2])));
    expect(pdf.drawn).toContainEqual({ index: 500, canvas: false, text: true });
    expect(pdf.drawn).not.toContainEqual({ index: 498, canvas: false, text: true });
  });

  it("opens at the saved position", async () => {
    const { scroller } = await show({ initialPosition: { page: 250, offset: 500 } });
    expect(scroller.scrollTop).toBe(top({ page: 250, offset: 500 }));
  });

  it("zooms with the buttons and keeps the place", async () => {
    const { scroller } = await show({ initialPosition: { page: 10, offset: 0 } });
    fireEvent.click(screen.getByRole("button", { name: t.zoomIn }));
    expect(screen.getByRole("button", { name: `${t.zoomReset} (110%)` })).toBeTruthy();
    expect(scroller.scrollTop).toBe(top({ page: 10, offset: 0 }, 1.1));
    fireEvent.click(screen.getByRole("button", { name: `${t.zoomReset} (110%)` }));
    expect(scroller.scrollTop).toBe(top({ page: 10, offset: 0 }));
  });

  it("keeps the zoom the user sees when the interface is larger", async () => {
    const { scroller } = await show({ initialPosition: { page: 10, offset: 0 } }, fakePdf(), 150);
    // Drawn at two thirds, which the window then enlarges back to 100%.
    expect(scroller.scrollTop).toBeCloseTo(top({ page: 10, offset: 0 }, 100 / 150));
    expect(screen.getByRole("button", { name: `${t.zoomReset} (100%)` })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.zoomIn }));
    expect(screen.getByRole("button", { name: `${t.zoomReset} (110%)` })).toBeTruthy();
    expect(scroller.scrollTop).toBeCloseTo(top({ page: 10, offset: 0 }, 110 / 150));
  });

  it("zooms with Ctrl + and Ctrl -, and stops at the ends", async () => {
    const { scroller } = await show();
    fireEvent.keyDown(scroller, { key: "=", ctrlKey: true });
    fireEvent.keyDown(scroller, { key: "+", ctrlKey: true });
    expect(screen.getByRole("button", { name: `${t.zoomReset} (125%)` })).toBeTruthy();
    for (let press = 0; press < 12; press++) fireEvent.keyDown(scroller, { key: "-", ctrlKey: true });
    expect(screen.getByRole("button", { name: `${t.zoomReset} (50%)` })).toBeTruthy();
    expect(screen.getByRole("button", { name: t.zoomOut })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: `${t.zoomReset} (50%)` }));
    expect(screen.getByRole("button", { name: `${t.zoomReset} (100%)` })).toBeTruthy();
    // Without Ctrl the keys belong to scrolling.
    fireEvent.keyDown(scroller, { key: "-" });
    expect(screen.getByRole("button", { name: `${t.zoomReset} (100%)` })).toBeTruthy();
  });

  it("tells the page on screen while the user scrolls", async () => {
    const onPage = vi.fn();
    const { scroller } = await show({ onPage });
    expect(onPage).toHaveBeenLastCalledWith(0, 1000);
    act(() => scrollTo(scroller, { page: 41, offset: 300 }));
    expect(onPage).toHaveBeenLastCalledWith(41, 1000);
  });

  it("is on the page asked, though the browser rounds the scroll", async () => {
    // A page of 800 points is 1066.67 pixels tall.
    const pdf = fakePdf(30, {}, { width: 800, height: 3200 / 3 });
    const { scroller, navigation } = await show({}, pdf);
    let rounded = 0;
    Object.defineProperty(scroller, "scrollTop", { get: () => rounded, set: (value: number) => (rounded = Math.floor(value)) });
    for (let page = 0; page < 30; page++) {
      act(() => navigation().goTo({ page, offset: 0 }));
      fireEvent.scroll(scroller);
      expect(navigation().position()).toEqual({ page, offset: 0 });
    }
    act(() => navigation().step(-1));
    fireEvent.scroll(scroller);
    expect(navigation().position().page).toBe(28);
  });

  it("is on the page asked, though the last ones cannot reach the top of the screen", async () => {
    const onPage = vi.fn();
    const { scroller, navigation, onPosition } = await show({ onPage }, fakePdf(5, {}, { width: 100, height: 200 }));
    const bottom = 12 + 5 * 212 - 600;
    let scrolled = 0;
    Object.defineProperty(scroller, "scrollTop", { get: () => scrolled, set: (value: number) => (scrolled = Math.min(value, bottom)) });
    act(() => navigation().goTo({ page: 3, offset: 0 }));
    fireEvent.scroll(scroller);
    expect(onPage).toHaveBeenLastCalledWith(3, 5);
    // The scroll does not move now, so there is no event.
    act(() => navigation().goTo({ page: 4, offset: 0 }));
    expect(onPage).toHaveBeenLastCalledWith(4, 5);
    await waitFor(() => expect(onPosition).toHaveBeenLastCalledWith(expect.objectContaining({ start: { page: 4, offset: 0 }, arrivedBy: "jump" }), 5));
    scroller.scrollTop = 212;
    fireEvent.scroll(scroller);
    expect(onPage).toHaveBeenLastCalledWith(1, 5);
  });

  it("turns the page for the reader frame", async () => {
    const { scroller, navigation } = await show({ initialPosition: { page: 3, offset: 400 } });
    act(() => navigation().step(1));
    expect(scroller.scrollTop).toBe(top({ page: 4, offset: 0 }));
    act(() => navigation().step(-1));
    expect(scroller.scrollTop).toBe(top({ page: 3, offset: 0 }));
  });

  it("reports the position on opening, after the scrolling settles, and on closing", async () => {
    const { scroller, onPosition, unmount } = await show({ initialPosition: { page: 7, offset: 0 } });
    await waitFor(() => expect(onPosition).toHaveBeenCalledWith(at({ page: 7, offset: 0 }), 1000));
    onPosition.mockClear();
    vi.useFakeTimers();
    act(() => scrollTo(scroller, { page: 20, offset: 0 }));
    act(() => scrollTo(scroller, { page: 21, offset: 250 }));
    act(() => vi.advanceTimersByTime(POSITION_DELAY - 1));
    expect(onPosition).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onPosition).toHaveBeenCalledExactlyOnceWith(at({ page: 21, offset: 250 }), 1000);
    act(() => scrollTo(scroller, { page: 30, offset: 0 }));
    unmount();
    expect(onPosition).toHaveBeenLastCalledWith(at({ page: 30, offset: 0 }), 1000);
  });

  it("tells a jump from reading, and how far the screen goes", async () => {
    const { scroller, onPosition, navigation } = await show();
    vi.useFakeTimers();
    onPosition.mockClear();
    act(() => navigation().step(1));
    fireEvent.scroll(scroller);
    act(() => navigation().goTo({ page: 40, offset: 0 }));
    fireEvent.scroll(scroller);
    // 600 px from the gap above the page: 588 of its 800.
    const screen = (page: number, arrivedBy: string) => ({ start: { page, offset: 0 }, end: { page, offset: 735 }, arrivedBy });
    expect(onPosition.mock.calls).toEqual([[screen(1, "reading"), 1000]]);
    act(() => vi.advanceTimersByTime(POSITION_DELAY));
    expect(onPosition).toHaveBeenLastCalledWith(screen(40, "jump"), 1000);
    act(() => scrollTo(scroller, { page: 41, offset: 0 }));
    act(() => vi.advanceTimersByTime(POSITION_DELAY));
    expect(onPosition).toHaveBeenLastCalledWith(screen(41, "reading"), 1000);
  });

  it("follows links inside the PDF and hands the web ones over", async () => {
    const area = { left: 0.1, top: 0.2, width: 0.5, height: 0.05 };
    const links = [
      { area, target: async () => ({ page: 12, offset: 250 }) },
      { area, target: "https://example.com/" },
      { area, target: async () => null },
    ];
    const { scroller, onExternalLink } = await show({}, fakePdf(1000, { 0: links }));
    const [inside, broken] = await screen.findAllByRole("button", { name: t.link });
    const web = screen.getByRole("button", { name: "https://example.com/" });
    expect(web.style.left).toBe("10%");
    fireEvent.click(web);
    expect(onExternalLink).toHaveBeenCalledExactlyOnceWith("https://example.com/");
    await act(async () => fireEvent.click(broken as HTMLElement));
    expect(scroller.scrollTop).toBe(0);
    await act(async () => fireEvent.click(inside as HTMLElement));
    expect(scroller.scrollTop).toBe(top({ page: 12, offset: 250 }));
  });

  it("tells that it is leaving only for a link that leads somewhere", async () => {
    const area = { left: 0.1, top: 0.2, width: 0.5, height: 0.05 };
    const links = [{ area, target: async () => null }, { area, target: async () => ({ page: 12, offset: 0 }) }];
    const onLeaving = vi.fn();
    await show({ onLeaving }, fakePdf(1000, { 0: links }));
    const [broken, inside] = await screen.findAllByRole("button", { name: t.link });
    await act(async () => fireEvent.click(broken as HTMLElement));
    expect(onLeaving).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(inside as HTMLElement));
    expect(onLeaving).toHaveBeenCalledOnce();
  });

  describe("the preview of a link", () => {
    const area = { left: 0.1, top: 0.2, width: 0.5, height: 0.05 };
    const rest = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const balloon = () => screen.queryByRole("dialog", { name: t.linkPreview });
    const links = [{ area, target: async () => ({ page: 500, offset: 250 }) }, { area, target: "https://example.com/" }, { area, target: async () => null }];

    it("shows the page it leads to, without moving the book, and lets it go", async () => {
      const pdf = fakePdf(1000, { 0: links });
      const { scroller } = await show({}, pdf);
      const [inside] = await screen.findAllByRole("button", { name: t.link });
      fireEvent.mouseEnter(inside as HTMLElement);
      expect(balloon()).toBeNull();
      const shown = await screen.findByRole("dialog", { name: t.linkPreview });
      const page = await screen.findByRole("img", { name: `${t.page} 501` });
      await waitFor(() => expect(pdf.drawn).toContainEqual({ index: 500, canvas: true, text: false }));
      // Drawn as wide as the balloon, from the place of the link.
      expect(page.style.width).toBe("480px");
      expect((page.parentElement as HTMLElement).scrollTop).toBeCloseTo((480 / SIZE.width) * SIZE.height * 0.25 - 12);
      expect(scroller.scrollTop).toBe(0);
      // The mouse goes over to the balloon, which stays.
      fireEvent.mouseLeave(inside as HTMLElement);
      fireEvent.mouseEnter(shown);
      await act(() => rest(LEAVE_DELAY_MS + 50));
      expect(balloon()).toBeTruthy();
      fireEvent.mouseLeave(shown);
      await waitFor(() => expect(balloon()).toBeNull());
      expect(pdf.released).toContain(500);
    });

    it("opens nothing for a web address, a broken link or while selecting", async () => {
      await show({}, fakePdf(1000, { 0: links }));
      const [inside, broken] = await screen.findAllByRole("button", { name: t.link });
      const hover = async (link: HTMLElement | undefined, buttons = 0) => {
        fireEvent.mouseEnter(link as HTMLElement, { buttons });
        await act(() => rest(PREVIEW_DELAY_MS + 50));
        expect(balloon()).toBeNull();
        fireEvent.mouseLeave(link as HTMLElement);
      };
      await hover(screen.getByRole("button", { name: "https://example.com/" }));
      await hover(broken);
      await hover(inside, 1);
    });

    it("closes on a click, which follows the link, and on scrolling", async () => {
      const { scroller } = await show({}, fakePdf(1000, { 0: links }));
      const [inside] = await screen.findAllByRole("button", { name: t.link });
      fireEvent.mouseEnter(inside as HTMLElement);
      await screen.findByRole("dialog", { name: t.linkPreview });
      scroller.scrollTop = 30;
      fireEvent.scroll(scroller);
      expect(balloon()).toBeNull();
      fireEvent.mouseLeave(inside as HTMLElement);
      fireEvent.mouseEnter(inside as HTMLElement);
      await screen.findByRole("dialog", { name: t.linkPreview });
      await act(async () => fireEvent.click(inside as HTMLElement));
      expect(balloon()).toBeNull();
      expect(scroller.scrollTop).toBe(top({ page: 500, offset: 250 }));
    });
  });

  it("marks a search result once the text of its page is there", async () => {
    const set = vi.fn();
    const remove = vi.fn();
    vi.stubGlobal("CSS", { highlights: { set, delete: remove } });
    vi.stubGlobal("Highlight", class { constructor(readonly range: Range) {} });
    const pdf = fakePdf();
    const open = vi.fn<OpenPdf>((...args) => {
      const task = pdf.open(...args);
      const withText = async () => {
        const doc = await task.promise;
        const page: PdfDocument["page"] = async (index) => {
          const handle = await doc.page(index);
          const draw: typeof handle.draw = (scale, canvas, text) => {
            if (text) text.innerHTML = "<span>um coração</span><span>partido e um coração</span><span>partido</span>";
            return handle.draw(scale, canvas, text);
          };
          return { ...handle, draw };
        };
        return { ...doc, page };
      };
      return { ...task, promise: withText() };
    });
    const { navigation } = await show({ loadEngine: async () => open });
    act(() => navigation().show(30, { match: "coração partido", occurrence: 1 }));
    await waitFor(() => expect(set).toHaveBeenCalled());
    const { range } = set.mock.calls[0]?.[1] as { range: Range };
    expect(range.toString()).toBe("coraçãopartido");
    expect(range.startContainer.textContent).toBe("partido e um coração");
    expect(range.startContainer.parentElement?.closest("[data-page]")?.getAttribute("data-page")).toBe("30");
    act(() => navigation().clearMark());
    expect(remove).toHaveBeenCalledWith("search");
    vi.unstubAllGlobals();
  });

  it("closes the document when it leaves", async () => {
    const { unmount, pdf } = await show();
    unmount();
    expect(pdf.destroy).toHaveBeenCalled();
  });

  it("reports a PDF that does not open", async () => {
    const onError = vi.fn();
    const failing = vi.fn<OpenPdf>(() => ({ promise: Promise.reject({ code: "reader_unavailable" }), destroy: async () => {} }));
    render(
      <Zoomable
        read={async () => ({ size: 0, bytes: new Uint8Array() })}
        initialPosition={null}
        onPosition={() => {}}
        onPage={() => {}}
        onReady={() => {}}
        onExternalLink={() => {}}
        onError={onError}
        {...NO_ANNOTATIONS}
        t={t}
        loadEngine={async () => failing}
      />,
    );
    await waitFor(() => expect(onError).toHaveBeenCalledWith({ code: "reader_unavailable" }));
    expect(screen.queryByRole("region")).toBeNull();
  });
});

describe("a jump to a highlight", () => {
  const highlight: Highlight = {
    id: "far",
    segment: 500,
    offset: 250,
    anchor: { parts: [{ page: 500, start: 0, end: 3, rects: [{ x: 0.1, y: 0.25, w: 0.5, h: 0.02 }] }] },
    quote: "far",
    prefix: "",
    suffix: "",
    color: "blue",
    note: null,
    orphan: false,
    source: "user",
    chapter: null,
    page: 501,
    createdAt: 0,
    updatedAt: 0,
  };

  it("goes to its page, counts as a jump and blinks it for a while", async () => {
    const { navigation, scroller, onPosition } = await show({ highlights: [highlight] });
    vi.useFakeTimers();
    act(() => navigation().showHighlight("far", { page: 500, offset: 250 }));
    expect(scroller.scrollTop).toBe(top({ page: 500, offset: 250 }));
    await act(() => vi.advanceTimersByTimeAsync(POSITION_DELAY));
    expect(onPosition).toHaveBeenLastCalledWith(at({ page: 500, offset: 250 }, "jump"), 1000);
    expect(document.querySelector('[data-highlight="far"] ~ [data-flash]')).not.toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(FLASH_MS));
    expect(document.querySelector("[data-flash]")).toBeNull();
  });
});

describe("with the bars over the pages", () => {
  it("tells the reader of the clicks that do nothing else, and turns the page with the ones on the sides", async () => {
    const onPageClick = vi.fn();
    const { scroller } = await show({ onPageClick, start: { pdfFlow: "pages", clickToTurn: true } });
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 600, 600));
    fireEvent.click(scroller, { clientX: 590 });
    await screen.findByRole("region", { name: "Page 2" });
    expect(onPageClick).not.toHaveBeenCalled();
    fireEvent.click(scroller, { clientX: 300 });
    expect(onPageClick).toHaveBeenLastCalledWith("single");
    fireEvent.doubleClick(scroller, { clientX: 300 });
    expect(onPageClick).toHaveBeenLastCalledWith("double");
    expect(onPageClick).toHaveBeenCalledTimes(2);
  });

  it("lets its line of tools grow when the buttons do not fit", async () => {
    await show();
    const line = screen.getByRole("toolbar").parentElement!;
    expect(line.classList.contains("flex-wrap")).toBe(true);
    expect(line.classList.contains("h-10")).toBe(false);
  });

  it("puts its tools where the reader says, and their keys still work", async () => {
    const toolbar = document.createElement("div");
    document.body.append(toolbar);
    await show({ toolbar });
    expect(toolbar.contains(screen.getByRole("toolbar"))).toBe(true);
    const zoom = () => screen.getByRole("button", { name: /Real size|%/ }).textContent;
    const before = zoom();
    fireEvent.keyDown(screen.getByRole("toolbar"), { key: "+", ctrlKey: true });
    expect(zoom()).not.toBe(before);
    toolbar.remove();
  });

  it("tells when an area is being marked, and how tall the scroll bar below is", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(615);
    const onPicking = vi.fn();
    const onScrollBar = vi.fn();
    await show({ onPicking, onScrollBar });
    expect(onScrollBar).toHaveBeenLastCalledWith(15);
    fireEvent.click(screen.getByRole("button", { name: t.enlargeArea }));
    expect(onPicking).toHaveBeenLastCalledWith(true);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onPicking).toHaveBeenLastCalledWith(false);
  });
});

describe("the text under the mouse", () => {
  /** The page has one sentence; the mouse is always on its fourth letter. */
  async function rest(on: (scroller: HTMLElement) => Element | null | undefined, more: { ctrl?: boolean; scroll?: boolean } = {}) {
    const watcher = { isOn: () => true, isWhole: () => true, rest: vi.fn(), out: vi.fn(), stay: vi.fn(), close: vi.fn() };
    const pdf = fakePdf(3, { 0: [{ target: "https://example.org/", area: { left: 0, top: 0, width: 0.1, height: 0.1 } }] });
    const { scroller } = await show({ textWatcher: watcher, textLanguage: "en" }, pdf);
    const layer = await waitFor(() => {
      const found = scroller.querySelector("[data-text-ready]");
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    const line = document.createElement("span");
    line.textContent = "One road.";
    layer.prepend(line);
    const box = [new DOMRect(0, 0, 50, 20)] as unknown as DOMRectList;
    const makeRange = document.createRange.bind(document);
    vi.spyOn(document, "createRange").mockImplementation(() => Object.assign(makeRange(), { getClientRects: () => box }));
    document.caretRangeFromPoint = () => {
      const range = makeRange();
      range.setStart(line.firstChild as Node, 4);
      return range;
    };
    vi.useFakeTimers();
    act(() => void on(scroller)?.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 5, clientY: 5 })));
    if (more.ctrl) fireEvent.keyDown(window, { key: "Control", ctrlKey: true });
    await act(() => vi.advanceTimersByTimeAsync(REST_MS));
    if (more.scroll) fireEvent.scroll(scroller);
    vi.useRealTimers();
    vi.mocked(document.createRange).mockRestore();
    return watcher;
  }
  const line = (scroller: HTMLElement) => scroller.querySelector("[data-text-ready] > span");

  it("is told when the mouse rests on the text of the page, and closed when it scrolls", async () => {
    const watcher = await rest(line, { scroll: true });
    expect(watcher.rest).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sentences: ["One road."], word: "road" }));
    expect(watcher.close).toHaveBeenCalled();
  });

  it("is not told on a link, a figure or while an area is being marked", async () => {
    const link = await rest(() => screen.getByRole("button", { name: "https://example.org/" }));
    expect(link.rest).not.toHaveBeenCalled();
    cleanup();
    const page = await rest((scroller) => scroller.querySelector("[data-sheet]"));
    expect(page.rest).not.toHaveBeenCalled();
    cleanup();
    const picking = await rest((scroller) => {
      fireEvent.click(screen.getByRole("button", { name: t.enlargeArea }));
      return scroller.querySelector("[data-page]")?.lastElementChild;
    });
    expect(picking.rest).not.toHaveBeenCalled();
  });

  it("gives the sentence even with Ctrl: a PDF does not tell where a paragraph ends", async () => {
    const watcher = await rest(line, { ctrl: true });
    expect(watcher.rest).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ word: "road" }));
  });
});
