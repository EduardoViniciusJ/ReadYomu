import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, HighlightPlace } from "../../contracts";
import { sampleAnnotations } from "../../dev/sampleAnnotations";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { bindColor, lastColor } from "../annotations/colors";
import { Reader } from "../Reader";
import { chooseTool } from "../testTools";
import type { BookViewControls, BookViewProps } from "../types";

const t = messages("pt-BR");
const rect = { left: 100, top: 100, width: 50, height: 10, right: 150, bottom: 110 } as DOMRect;
const place = (offset: number): HighlightPlace => ({ segment: 0, offset, anchor: { cfi: `epubcfi(/6/2!/4/2,/1:${offset},/1:${offset + 5})` }, quote: `frase ${offset}`, prefix: "", suffix: "" });

async function open(overrides: Partial<Backend> = {}, settings = {}) {
  let props = null as BookViewProps | null;
  const View = (next: BookViewProps) => {
    props = next;
    return null;
  };
  const annotations = sampleAnnotations([], []);
  const createHighlight = vi.fn(annotations.createHighlight);
  const backend: Backend = { ...sampleBackend(0), ...annotations, createHighlight, ...overrides };
  const book = { id: "b1", title: "T", author: null, language: null, format: "epub", status: "reading", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null } as const;
  render(<Reader backend={backend} book={book} language="pt-BR" t={t} settings={{ ...DEFAULT_READING_SETTINGS, ...settings }} onClose={() => {}} views={{ epub: View, txt: View, pdf: View }} />);
  const view = () => props as BookViewProps;
  const controls = { clearSelection: vi.fn(), focus: vi.fn(), place: () => null } as unknown as BookViewControls;
  await act(async () => view().onReady([], controls));
  const select = (offset: number, markable = true, unchanged: () => boolean = () => true) =>
    act(async () => view().onSelection({ place: place(offset), text: `frase ${offset}`, rect, markable: markable || undefined, unchanged: markable ? unchanged : undefined }));
  return { select, createHighlight, controls };
}

const press = (key: string) => act(async () => void fireEvent.keyDown(window, { key }));
const badge = () => screen.queryByRole("region", { name: new RegExp(t.markerOn) });
const menu = () => screen.queryByRole("dialog");
const colors = (call: unknown[]) => call[2];

beforeEach(() => {
  // jsdom has no layout, and no DOMRect.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("DOMRect", class { constructor(public x = 0, public y = 0, public width = 0, public height = 0) {} });
  bindColor("yellow", () => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("marker mode", () => {
  it("highlights three selections in a row, in the current color, with no menu", async () => {
    const { select, createHighlight, controls } = await open();
    await press("m");
    expect(badge()).not.toBeNull();
    await select(1);
    await select(10);
    await press("3");
    await select(20);

    expect(createHighlight.mock.calls.map(colors)).toEqual(["yellow", "yellow", "blue"]);
    expect(within(badge() as HTMLElement).getByRole("status").textContent).toContain(t.colorBlue);
    expect(controls.clearSelection).toHaveBeenCalled();
    expect(menu()).toBeNull();
  });

  it("opens the usual menu for what is not dragged, and saves nothing", async () => {
    const { select, createHighlight } = await open();
    await press("m");
    await select(1, false);
    expect(createHighlight).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
  });

  it("saves once when the view tells the same selection twice", async () => {
    let saved = () => {};
    const createHighlight = vi.fn(() => new Promise<never>((resolve) => (saved = resolve as () => void)));
    const { select } = await open({ createHighlight });
    await press("m");
    // The same gesture, told twice.
    const gesture = () => true;
    await select(1, true, gesture);
    await select(1, true, gesture);
    expect(createHighlight).toHaveBeenCalledOnce();
    saved();
  });

  it("leaves the selection on screen when it cannot be saved", async () => {
    const { select, controls } = await open({ createHighlight: () => Promise.reject({ code: "database_error" }) });
    await press("m");
    vi.mocked(controls.clearSelection).mockClear();
    await select(1);
    expect(controls.clearSelection).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("is turned on in the menu of tools and off with Esc, back to the usual menu", async () => {
    const { select, createHighlight } = await open();
    await chooseTool(t.toolMarker);
    expect(badge()).not.toBeNull();
    await press("Escape");
    expect(badge()).toBeNull();
    await select(1);
    expect(createHighlight).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
  });

  it("does not paint what was selected before it was turned on", async () => {
    const { select, createHighlight, controls } = await open();
    await select(1);
    await press("m");
    expect(controls.clearSelection).toHaveBeenCalled();
    expect(menu()).toBeNull();
    expect(createHighlight).not.toHaveBeenCalled();
  });

  it("is a column in the side margin, with the color in its name and not written", async () => {
    await open();
    await press("m");
    const sign = badge() as HTMLElement;
    expect(sign.getAttribute("aria-label")).toBe(`${t.markerOn}: ${t.colorYellow}`);
    expect(sign.getAttribute("title")).toContain(t.colorYellow);
    expect(sign.className).toContain("flex-col");
    expect(sign.hasAttribute("data-under-bar")).toBe(false);
    const written = [...sign.querySelectorAll("*")].filter((each) => each.childElementCount === 0 && each.textContent?.includes(t.colorYellow));
    expect(written.every((each) => each.closest(".sr-only"))).toBe(true);
  });

  it("is a small button where there is no margin, and opens from it", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    await open({}, { pageMargin: 8 });
    await press("m");
    const small = within(badge() as HTMLElement).getByRole("button", { name: new RegExp(t.markerOn) });
    expect(within(badge() as HTMLElement).queryByRole("button", { name: t.markerExit })).toBeNull();
    fireEvent.click(small);
    expect(within(badge() as HTMLElement).getByRole("button", { name: t.markerExit })).toBeTruthy();
    vi.restoreAllMocks();
  });

  it("leaves the number keys to the menu of a selection while it is open", async () => {
    const { select, createHighlight } = await open();
    await press("m");
    await select(1, false);
    await press("3");
    expect(createHighlight.mock.calls.map(colors)).toEqual(["blue"]);
  });

  it("does not clear the text the user is selecting when an earlier one is saved", async () => {
    let saved = () => {};
    const createHighlight = vi.fn(() => new Promise<never>((resolve) => (saved = () => resolve({ id: "h1", ...place(1), color: "yellow", note: null } as never))));
    const { select, controls } = await open({ createHighlight });
    await press("m");
    vi.mocked(controls.clearSelection).mockClear();
    let pressedAgain = false;
    await select(1, true, () => !pressedAgain);
    pressedAgain = true;
    await act(async () => saved());
    expect(controls.clearSelection).not.toHaveBeenCalled();
  });

  it("tries to save once for each gesture: scrolling does not try again", async () => {
    const createHighlight = vi.fn(() => Promise.reject({ code: "database_error" }));
    const { select } = await open({ createHighlight });
    await press("m");
    const gesture = () => true;
    await select(1, true, gesture);
    // The book scrolled: the view tells the selection that stayed.
    await select(1, true, gesture);
    expect(createHighlight).toHaveBeenCalledOnce();
    expect(menu()).toBeNull();
    await select(1, true, () => true);
    expect(createHighlight).toHaveBeenCalledTimes(2);
  });

  it("is left alone by its keys while the canvas covers the book", async () => {
    await open();
    await press("m");
    await chooseTool(t.bookCanvas);
    fireEvent.click(screen.getByRole("button", { name: t.canvasFull }));
    await press("3");
    expect(lastColor()).toBe("yellow");
    await press("Escape");
    expect(badge()).not.toBeNull();
    // Esc did what it does without the mode: the canvas went back beside the book.
    expect(screen.getByRole("button", { name: t.canvasFull })).toBeTruthy();
  });

  it("gives the keyboard back to the book after a click on its sign", async () => {
    const { controls } = await open();
    await press("m");
    const sign = within(badge() as HTMLElement);
    fireEvent.click(sign.getByRole("button", { name: `${t.colorBlue} (3)` }));
    expect(controls.focus).toHaveBeenCalledTimes(1);
    fireEvent.click(sign.getByRole("button", { name: t.markerExit }));
    expect(controls.focus).toHaveBeenCalledTimes(2);
    expect(badge()).toBeNull();
  });

  it("paints nothing while a note is being written", async () => {
    const { select, createHighlight } = await open();
    await select(1, false);
    fireEvent.click(screen.getByRole("button", { name: t.writeNote }));
    await press("m");
    await select(10);
    expect(createHighlight).not.toHaveBeenCalled();
  });
});
