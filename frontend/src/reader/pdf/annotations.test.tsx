import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookNote, Highlight, HighlightPlace } from "../../contracts";
import { messages } from "../../i18n";
import { rangeAt } from "../textMatch";
import type { PdfDocument } from "./engine";
import { type PdfNavigation, PdfScroller, type PdfScrollerProps, type PdfSettings } from "./PdfScroller";
import { linesHtml, stubLayout, PLAIN } from "./testPages";

const t = messages("pt-BR");
let restore = () => {};
beforeEach(() => {
  restore = stubLayout();
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});
afterEach(() => {
  cleanup();
  document.getSelection()?.removeAllRanges();
  restore();
});

/** Thirty pages of three lines. */
const doc: PdfDocument = {
  pageCount: 30,
  page: async (index) => ({
    size: { width: 600, height: 800 },
    draw: (_scale, _canvas, text) => {
      if (text) text.innerHTML = linesHtml([`página ${index}`, "um coração 😀", "aberto no texto"]);
      return { done: Promise.resolve(), cancel: () => {} };
    },
    links: async () => [],
    release: () => {},
  }),
};

async function open(saved: { highlights?: Highlight[]; notes?: BookNote[]; settings?: PdfSettings } = {}) {
  const listeners = { onSelection: vi.fn(), onAnnotation: vi.fn(), onHighlightMoved: vi.fn() };
  let navigation = null as PdfNavigation | null;
  const props: PdfScrollerProps = {
    read: async () => ({ size: 0, bytes: new Uint8Array() }),
    initialPosition: null,
    onPosition: () => {},
    onPage: () => {},
    onReady: (next) => (navigation = next),
    onError: () => {},
    onExternalLink: () => {},
    settings: PLAIN,
    onSettings: () => {},
    t,
    loadEngine,
    highlights: [],
    notes: [],
    ...listeners,
    ...saved,
  };
  const view = render(<PdfScroller {...props} />);
  await waitFor(() => layer(0));
  return { ...listeners, props, view, navigation: () => navigation as PdfNavigation };
}
const loadEngine = async () => () => ({ promise: Promise.resolve(doc), destroy: async () => {} });

function layer(page: number): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-page="${page}"] [data-text-ready]`) ?? expect.fail(`page ${page} has no text`);
}

function selectFrom(page: number, start: string, through: number, end: string) {
  const [from, to] = [layer(page), layer(through)];
  const at = (to.textContent?.indexOf(end) ?? 0) + end.length;
  const first = rangeAt(from, from.textContent?.indexOf(start) ?? 0, from.textContent?.length ?? 0);
  const last = rangeAt(to, at - 1, at);
  document.getSelection()?.setBaseAndExtent(first.startContainer, first.startOffset, last.endContainer, last.endOffset);
  fireEvent(document, new Event("selectionchange"));
}
const press = () => fireEvent(layer(0), new Event("pointerdown", { bubbles: true }));
const release = () => fireEvent(window, new Event("pointerup"));

async function placeOfSelection(): Promise<HighlightPlace> {
  const { onSelection, view } = await open();
  act(() => selectFrom(0, "coração", 0, "aberto"));
  release();
  fireEvent.keyUp(document, { key: "Shift" });
  await waitFor(() => expect(onSelection).toHaveBeenCalled());
  view.unmount();
  return onSelection.mock.calls[0]?.[0].place;
}

const saved = (place: HighlightPlace, more: Partial<Highlight> = {}): Highlight => ({
  ...place,
  id: "h1",
  color: "blue",
  note: null,
  orphan: false,
  source: "user",
  chapter: null,
  page: null,
  createdAt: 1,
  updatedAt: 1,
  ...more,
});

describe("selecting in a PDF", () => {
  it("says which selections the marker may paint: dragged, not clicked", async () => {
    const { onSelection } = await open();
    const drag = async (to: number) => {
      onSelection.mockClear();
      fireEvent(layer(0), new MouseEvent("pointerdown", { bubbles: true, clientX: 10 }));
      act(() => selectFrom(0, "coração", 0, "aberto"));
      fireEvent(window, new MouseEvent("pointerup", { clientX: to }));
      await waitFor(() => expect(onSelection).toHaveBeenCalled());
      return onSelection.mock.calls.at(-1)?.[0];
    };
    expect((await drag(90)).markable).toBe(true);
    expect((await drag(10)).markable).toBeUndefined();
  });

  it("tells where the selection ends and all it takes of the screen", async () => {
    const { onSelection } = await open();
    press();
    act(() => selectFrom(0, "coração", 0, "aberto"));
    release();
    await waitFor(() => expect(onSelection).toHaveBeenCalled());
    const { rect, area } = onSelection.mock.calls[0]?.[0];
    expect(rect).toMatchObject({ top: 40, height: 20 });
    expect(area).toMatchObject({ top: 20, height: 40 });
  });

  it("waits for the button to be released, and tells the place", async () => {
    const { onSelection } = await open();
    press();
    act(() => selectFrom(0, "coração", 0, "aberto"));
    fireEvent.keyUp(document, { key: "Shift" });
    await new Promise((done) => setTimeout(done, 5));
    expect(onSelection).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(onSelection).toHaveBeenCalledOnce());
    expect(onSelection).toHaveBeenCalledWith(expect.objectContaining({ text: "coração 😀 aberto", place: expect.objectContaining({ segment: 0 }) }));
    act(() => document.getSelection()?.removeAllRanges());
    fireEvent(document, new Event("selectionchange"));
    expect(onSelection).toHaveBeenLastCalledWith(null);
  });

  it("keeps the pages of the selection when they leave the screen, also the ones in between", async () => {
    const { onSelection, navigation } = await open();
    act(() => selectFrom(0, "coração", 0, "aberto"));
    act(() => navigation().goTo({ page: 8, offset: 0 }));
    await waitFor(() => layer(8));
    expect(document.querySelector('[data-page="4"]')).toBeNull();
    act(() => selectFrom(0, "coração", 8, "página 8"));
    fireEvent.keyUp(document, { key: "Shift" });
    await waitFor(() => expect(onSelection).toHaveBeenCalled());
    const { place } = onSelection.mock.lastCall?.[0];
    expect(place.anchor.parts.map(({ page }: { page: number }) => page)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(place.quote).toContain("página 4 um coração");
  });

  it("clears only a selection of its own, never the cursor of a note being written", async () => {
    const { navigation } = await open();
    const note = document.body.appendChild(document.createElement("p"));
    note.textContent = "a note";
    document.getSelection()?.collapse(note.firstChild, 2);
    act(() => navigation().clearSelection());
    expect(document.getSelection()?.anchorNode).toBe(note.firstChild);
    note.remove();
    act(() => selectFrom(0, "coração", 0, "aberto"));
    act(() => navigation().clearSelection());
    expect(document.getSelection()?.rangeCount).toBe(0);
  });

  it("says that more than 20 pages are too many", async () => {
    const { onSelection, navigation } = await open();
    act(() => selectFrom(0, "coração", 0, "aberto"));
    act(() => navigation().goTo({ page: 25, offset: 0 }));
    await waitFor(() => layer(25));
    act(() => selectFrom(0, "coração", 25, "página 25"));
    fireEvent.keyUp(document, { key: "Shift" });
    await waitFor(() => expect(onSelection).toHaveBeenLastCalledWith(expect.objectContaining({ place: null, whyNot: "errorInvalidAnchor", text: "" })));
    expect(document.querySelectorAll("[data-page]").length).toBeLessThan(10);
  });
});

describe("the place of a passage the AI wants", () => {
  it("is found in a page that is not on screen, without going there", async () => {
    const { navigation, onSelection } = await open();
    const part = { segment: 20, start: 0, end: 17, text: "coração 😀 aberto" };
    const place = await navigation().locate?.({ requestId: "r1", bookId: "b1", waitMs: 1000, parts: [part], prefix: "", suffix: "" });
    expect(place).toMatchObject({ segment: 20, quote: "coração 😀 aberto" });
    expect(navigation().position()).toEqual({ page: 0, offset: 0 });
    expect(document.querySelector('[data-page="20"]')).toBeNull();
    expect(onSelection).not.toHaveBeenCalled();
  });
});

describe("highlights of a PDF", () => {
  it("are painted again on reopening, at any zoom", async () => {
    const place = await placeOfSelection();
    for (const pdfZoom of [100, 150]) {
      const { view, onHighlightMoved } = await open({ highlights: [saved(place, { note: "x" })], settings: { ...PLAIN, pdfZoom } });
      const painted = document.querySelector('[data-page="0"] [data-highlight="h1"]');
      const lines = Array.from(painted?.children ?? [], (line) => (line as HTMLElement).style);
      expect(lines.map(({ top, height }) => [top, height])).toEqual([["2.5%", "2.5%"], ["5%", "2.5%"]]);
      expect(lines[0]?.background).toBe("var(--highlight-blue)");
      expect(document.querySelectorAll("[data-has-note]")).toHaveLength(1);
      expect(onHighlightMoved).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it("open with a click, the newest first, or with the keyboard", async () => {
    const place = await placeOfSelection();
    const { onAnnotation, navigation } = await open({ highlights: [saved(place), saved(place, { id: "h2", createdAt: 2 })] });
    fireEvent.click(layer(0), { clientX: 5, clientY: 30 });
    expect(onAnnotation).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "highlight", id: "h2" }));
    fireEvent.click(layer(0), { clientX: 5, clientY: 300 });
    expect(onAnnotation).toHaveBeenCalledOnce();
    expect(navigation().nextHighlight(null)?.id).toBe("h1");
    expect(navigation().nextHighlight("h1")?.id).toBe("h2");
  });

  it("are looked for in the page, once, when the text is elsewhere", async () => {
    const place = await placeOfSelection();
    const parts = "parts" in place.anchor ? place.anchor.parts : [];
    const wrong = { ...place, anchor: { parts: parts.map((part) => ({ ...part, start: part.start + 4, end: part.end + 4 })) } };
    const { onHighlightMoved, props, view } = await open({ highlights: [saved(wrong)] });
    await waitFor(() => expect(onHighlightMoved).toHaveBeenCalledExactlyOnceWith("h1", place));
    view.rerender(<PdfScroller {...props} highlights={[saved(wrong)]} />);
    expect(onHighlightMoved).toHaveBeenCalledOnce();
  });

  it("show the loose notes of the page at their height", async () => {
    const note: BookNote = { id: "n1", segment: 0, offset: 500, anchor: { page: 0, y: 0.5 }, body: "x", source: "user", chapter: null, page: null, createdAt: 0, updatedAt: 0 };
    const { onAnnotation } = await open({ notes: [note] });
    const mark = document.querySelector<HTMLElement>('[data-page="0"] button');
    expect(mark?.style.top).toBe("400px");
    fireEvent.click(mark as HTMLElement);
    expect(onAnnotation).toHaveBeenCalledWith(expect.objectContaining({ kind: "note", id: "n1" }));
  });
});
