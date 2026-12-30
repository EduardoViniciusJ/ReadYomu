// Every tool of the reader has a way with the mouse and one with the keyboard, in every format.

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BookFormat, BookSummary, PageTheme } from "../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../dev/sampleBackend";
import { messages } from "../i18n";
import { MemoryCenter } from "../memory/MemoryCenter";
import { cornerColor } from "./BookmarkCorner";
import { contrast, pageColors, PRESET_COLORS } from "./epub/pageColors";
import { Reader } from "./Reader";
import { chooseTool, closeTools, openTools, toolItem } from "./testTools";
import type { BookViewControls, BookViewProps } from "./types";

const t = messages("pt-BR");
const BOOK: BookSummary = { id: "b1", title: "The Salt Road", author: null, language: "en", format: "epub", status: "reading", progress: 0.1, lastOpenedAt: null, importedAt: 0, pageCount: null };
const FORMATS = ["epub", "txt", "pdf"] as const;

afterEach(cleanup);

async function open(format: BookFormat) {
  let view: BookViewProps | null = null;
  const View = (props: BookViewProps) => {
    view = props;
    return <div data-testid="view" tabIndex={0} />;
  };
  const controls = {
    goLeft: vi.fn(), goRight: vi.fn(), goTo: vi.fn(), goToPage: vi.fn(() => true), goToProgress: vi.fn(), goToPlace: vi.fn(),
    place: vi.fn(() => ({ cfi: "", segment: 1, offset: 40, quote: "Here" })),
    savePosition: vi.fn(async () => {}), show: vi.fn(), clearMark: vi.fn(), clearSelection: vi.fn(), focus: vi.fn(), nextHighlight: vi.fn(() => null),
  } satisfies BookViewControls;
  const backend = sampleBackend(0);
  const onClose = vi.fn();
  const add = vi.spyOn(backend, "addBookmark");
  const full = vi.spyOn(backend, "setFullScreen").mockResolvedValue();
  render(<MemoryCenter backend={backend} bookId="b1" t={t}><Reader backend={backend} book={{ ...BOOK, format }} language="pt-BR" t={t} settings={DEFAULT_READING_SETTINGS} onClose={onClose} views={{ epub: View, txt: View, pdf: View }} engine={null} /></MemoryCenter>);
  await act(async () => view!.onReady([{ label: "One", href: "one" }], controls));
  act(() => view!.onLocation({ progress: 0.4, chapter: "One", tocHref: "one", page: null, visible: { start: { segment: 1, offset: 40 }, end: { segment: 1, offset: 90 } } }));
  return { controls, add, full, onClose };
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (key: string, more = {}) => act(async () => void fireEvent.keyDown(document.body, { key, ...more }));
const click = (name: string) => act(async () => void fireEvent.click(button(name)));

/** What shows that it is open. */
const SHOWS = {
  search: () => screen.queryByRole("searchbox") ?? screen.queryByRole("textbox", { name: t.searchBook }),
  goTo: () => screen.queryByRole("dialog", { name: t.goTo }),
  note: () => screen.queryByRole("dialog"),
};

describe.each(FORMATS)("the tools of the reader for a %s", (format) => {
  it("are all in the bars: nothing depends on a shortcut", async () => {
    await open(format);
    const names = within(screen.getByRole("banner")).getAllByRole("button").map((each) => each.getAttribute("aria-label") ?? each.textContent);
    expect(names).toEqual([t.library, t.placeBack, t.placeForward, t.searchBook, t.readingSettings, t.aiPanel, t.sidePanel, t.moreTools]);
    expect(button(t.bookmark)).toBeTruthy();
    await openTools();
    const tools = [...screen.getByRole("menu").children].map((each) => each.querySelector("span.min-w-0")?.firstChild?.textContent ?? each.firstChild?.nextSibling?.textContent);
    expect(tools).toEqual([t.readAloud, ...(format === "pdf" ? [] : [t.speedReading]), t.noteHere, t.toolMarker, t.translateHover, t.splitScreen, t.bookCanvas, t.readUntilHere, t.fullScreen]);
  });

  it("have the keys they announce", async () => {
    const { controls, add, full } = await open(format);
    await press("ArrowRight");
    await press("ArrowLeft");
    expect([controls.goRight, controls.goLeft].map((go) => go.mock.calls.length)).toEqual([1, 1]);
    await press("d", { ctrlKey: true });
    expect(add).toHaveBeenCalledOnce();
    await press("F11");
    expect(full).toHaveBeenLastCalledWith(true);
    await press("f", { ctrlKey: true });
    expect(SHOWS.search()).toBeTruthy();
    await press("Escape");
    expect(SHOWS.search()).toBeNull();
    await press("m", { ctrlKey: true });
    expect(SHOWS.note()).toBeTruthy();
  });

  it("do the same with the mouse", async () => {
    const { add, full, onClose } = await open(format);
    await click(t.bookmark);
    expect(add).toHaveBeenCalledOnce();
    expect(button(t.bookmark).getAttribute("aria-pressed")).toBe("true");
    await chooseTool(t.fullScreen);
    expect(full).toHaveBeenLastCalledWith(true);
    await click(t.searchBook);
    expect(SHOWS.search()).toBeTruthy();
    await click(t.searchBook);
    await act(async () => void fireEvent.click(screen.getByRole("status", { name: t.progress }).closest("button") as HTMLElement));
    expect(SHOWS.goTo()).toBeTruthy();
    await press("Escape");
    await chooseTool(t.noteHere);
    expect(SHOWS.note()).toBeTruthy();
    await click(t.library);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("the bar of the reader", () => {
  it("opens the AI and closes it with the same button, whatever was open", async () => {
    await open("epub");
    const pressed = () => [t.aiPanel, t.sidePanel].map((name) => button(name).getAttribute("aria-pressed"));
    await click(t.sidePanel);
    expect(pressed()).toEqual(["false", "true"]);
    await click(t.aiPanel);
    expect(pressed()).toEqual(["true", "true"]);
    await click(t.aiPanel);
    expect(pressed()).toEqual(["false", "false"]);
  });

  it("has the memory of the AI with the AI", async () => {
    // jsdom has no adopted stylesheets nor showModal(); the app's web engines do.
    Object.defineProperty(document, "adoptedStyleSheets", { configurable: true, value: [] });
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    await open("epub");
    await click(t.aiPanel);
    await click(t.memory);
    expect(screen.getByRole("dialog", { name: t.memory })).toBeTruthy();
    delete (document as Partial<Document>).adoptedStyleSheets;
  });

  it("shows under the dots what is on, with the keys", async () => {
    await open("epub");
    await openTools();
    expect(toolItem(t.readAloud).getAttribute("aria-checked")).toBe("false");
    expect(toolItem(t.noteHere).getAttribute("aria-keyshortcuts")).toBe("Control+M");
    await closeTools();
    await chooseTool(t.readAloud);
    await openTools();
    expect(toolItem(t.readAloud).getAttribute("aria-checked")).toBe("true");
  });

  it("closes the menu when a click lands inside the book", async () => {
    await open("epub");
    await openTools();
    await act(async () => void fireEvent.blur(window));
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

it("shows the corner of the page on every page color", () => {
  const pages = [
    ...(["light", "sepia", "gray", "dark", "contrast"] as PageTheme[]).map((pageTheme) => pageColors({ ...DEFAULT_READING_SETTINGS, pageTheme })),
    ...[...PRESET_COLORS, "#808080", "#0969da", "#4493f8"].map((customColor) => pageColors({ ...DEFAULT_READING_SETTINGS, pageTheme: "custom", customColor })),
  ];
  for (const page of pages)
    for (const marked of [true, false]) expect(contrast(cornerColor(page, marked), page.background), page.background).toBeGreaterThanOrEqual(3);
});
