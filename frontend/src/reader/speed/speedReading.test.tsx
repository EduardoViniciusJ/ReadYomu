import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary, Highlight, ReadingSettings } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { MemoryCenter } from "../../memory/MemoryCenter";
import { Reader } from "../Reader";
import type { BookViewControls, BookViewProps } from "../types";
import { fakeSentence, fakeSource } from "./fakeSpeed";
import { chooseTool, openTools } from "../testTools";

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom has <dialog>, but not showModal().
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const t = messages("en");
const book: BookSummary = { id: "b1", title: "The Salt Road", author: null, language: "en", format: "epub", status: "reading", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null };
const FAST: ReadingSettings = { ...DEFAULT_READING_SETTINGS, speedReadingWpm: 300 };

const highlight = (more: Partial<Highlight> = {}): Highlight => ({
  id: "h1", segment: 0, offset: 0, anchor: { cfi: "epubcfi(/6)" }, quote: "One two three.", prefix: "", suffix: "", color: "green", note: null, orphan: false,
  source: "user", chapter: null, page: null, createdAt: 0, updatedAt: 0, ...more,
});

interface Options {
  sentences?: ReturnType<typeof fakeSentence>[];
  format?: BookSummary["format"];
  highlights?: Highlight[];
  /** The AI saved something for the first time, and a notice says so over the reader. */
  noticeDue?: boolean;
}

async function show({ sentences = [fakeSentence("One two three."), fakeSentence("Four five.")], format = "epub", highlights = [], noticeDue = false }: Options = {}) {
  const speed = fakeSource(sentences);
  const controls = { goLeft: vi.fn(), goRight: vi.fn(), goTo: vi.fn(), goToPage: vi.fn(() => true), goToPlace: vi.fn(), place: () => null, savePosition: async () => {}, show: vi.fn(), clearMark: vi.fn(), clearSelection: vi.fn(), focus: vi.fn(), nextHighlight: () => null, speed: speed.source } as BookViewControls;
  let props: BookViewProps | null = null;
  const View = (next: BookViewProps) => {
    props = next;
    return null;
  };
  const backend: Backend = { ...sampleBackend(0), listHighlights: async () => highlights };
  vi.spyOn(backend, "getMemory").mockResolvedValue({ book: [], user: [], pending: [], userOn: true, noticeDue });
  const create = vi.spyOn(backend, "createHighlight").mockImplementation(async (_book, place, color, note) => highlight({ ...place, id: "new", color, note }));
  const setColor = vi.spyOn(backend, "setHighlightColor").mockResolvedValue(undefined as never);
  const saveSettings = vi.spyOn(backend, "setReadingSettings");
  const onClose = vi.fn();
  render(
    <MemoryCenter backend={backend} bookId={book.id} t={t}>
      <Reader backend={backend} book={{ ...book, format }} language="en" t={t} settings={FAST} onClose={onClose} views={{ epub: View, txt: View, pdf: View }} engine={null} />
    </MemoryCenter>,
  );
  await act(async () => props!.onReady([], controls));
  return { ...speed, sentences, controls, create, setColor, saveSettings, onClose, moveByHand: () => act(() => props!.onMoved?.()) };
}

const after = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const start = () => chooseTool(t.speedReading);
const press = (key: string, target: Element | Window = window) => act(async () => void fireEvent.keyDown(target, { key }));
const dialog = () => screen.queryByRole("dialog", { name: t.speedReading });
const word = () => screen.getByTestId("speed-word").textContent;

describe("speed reading", () => {
  it("opens paused with the whole sentence, plays with the space bar and pauses with it", async () => {
    await show();
    await start();
    expect(word()).toBe("One");
    expect(within(dialog()!).getByText("three.")).toBeTruthy();
    await press(" ");
    await after(200);
    expect(word()).toBe("two");
    // Only the word while it plays.
    expect(within(dialog()!).queryByText("three.")).toBeNull();
    await press(" ");
    await after(5_000);
    expect(word()).toBe("two");
    expect(within(dialog()!).getAllByText("two").find((each) => each.getAttribute("aria-current"))).toBeTruthy();
  });

  it("puts the guide letter alone in the middle, in red", async () => {
    await show({ sentences: [fakeSentence("Leitura.")] });
    await start();
    const parts = [...screen.getByTestId("speed-word").children] as HTMLElement[];
    expect(parts.map(({ textContent }) => textContent)).toEqual(["Le", "i", "tura."]);
    expect(parts[1]!.style.color).toBe("rgb(220, 38, 38)");
  });

  it("is not there for a PDF", async () => {
    await show({ format: "pdf" });
    await openTools();
    expect(screen.getByRole("menu").textContent).toContain(t.readAloud);
    expect(screen.getByRole("menu").textContent).not.toContain(t.speedReading);
  });

  it("starts the sentence again with the left arrow, without turning the page", async () => {
    const { controls } = await show();
    await start();
    await press(" ");
    await after(400);
    expect(word()).toBe("three.");
    await press("ArrowLeft");
    expect(word()).toBe("One");
    expect(controls.goLeft).not.toHaveBeenCalled();
  });

  it("changes the speed with the arrows and keeps it", async () => {
    const { saveSettings } = await show();
    await start();
    await press("ArrowUp");
    expect(screen.getByText("325 words per minute")).toBeTruthy();
    expect(saveSettings).toHaveBeenLastCalledWith({ ...FAST, speedReadingWpm: 325 });
    await press("ArrowDown");
    await press("ArrowDown");
    expect(screen.getByText("275 words per minute")).toBeTruthy();
  });

  it("goes back to the book with Esc, and only that", async () => {
    const { controls, onClose, clear } = await show();
    await start();
    await press("Escape");
    expect(dialog()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(controls.focus).toHaveBeenCalled();
    // The sentence stays marked on the page.
    expect(clear).not.toHaveBeenCalled();
  });

  it("goes on from the same word when the user did not move, and from the screen when they did", async () => {
    const { open, clear, sentences, moveByHand } = await show();
    await start();
    await press(" ");
    await after(200);
    await press("Escape");
    await start();
    expect([word(), open.mock.calls.length]).toEqual(["two", 1]);
    await press("Escape");
    await moveByHand();
    expect(clear).toHaveBeenCalledOnce();
    await start();
    expect([word(), open.mock.calls.length]).toEqual(["One", 2]);
    await press("Escape");
    // A link inside the book moves without telling.
    sentences[0]!.isOnScreen.mockReturnValue(false);
    await start();
    expect(open).toHaveBeenCalledTimes(3);
  });

  it("starts at new selected text even without having moved", async () => {
    const { open, hasSelection } = await show();
    await start();
    await press("Escape");
    hasSelection.mockReturnValue(true);
    await start();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("pauses when the window loses the focus", async () => {
    await show();
    await start();
    await press(" ");
    act(() => void window.dispatchEvent(new Event("blur")));
    await after(5_000);
    expect(word()).toBe("One");
  });

  it("pauses when a window of the app opens over it, as the memory does from its notice", async () => {
    await show({ noticeDue: true });
    await start();
    await press(" ");
    await after(250);
    const seen = word();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.memorySee })));
    expect(screen.getByRole("dialog", { name: t.memory })).toBeTruthy();
    await after(5_000);
    expect(word()).toBe(seen);
  });

  it("goes on while the notice of the memory only waits in the corner", async () => {
    await show({ noticeDue: true });
    await start();
    await press(" ");
    await after(5_000);
    expect(word()).not.toBe("One");
  });

  it("keeps the keys and the buttons of the reader from acting under it", async () => {
    const { controls } = await show();
    await start();
    await act(async () => void fireEvent.keyDown(window, { key: "f", ctrlKey: true }));
    await press("ArrowRight");
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(controls.goRight).not.toHaveBeenCalled();
    expect(document.querySelector("header")?.closest("[inert]")).toBeTruthy();
  });

  it("highlights the sentence with a color", async () => {
    const { create, sentences } = await show();
    await start();
    await press("2");
    expect(create).toHaveBeenCalledExactlyOnceWith("b1", sentences[0]!.place(), "green", null);
  });

  it("does not highlight while it plays", async () => {
    const { create } = await show();
    await start();
    await press(" ");
    await press("2");
    expect(create).not.toHaveBeenCalled();
  });

  it("writes a note on the sentence; the space bar writes and Esc leaves only the note", async () => {
    const { create } = await show();
    await start();
    await press("n");
    const field = screen.getByRole("textbox", { name: t.note });
    await press(" ", field);
    await press("2", field);
    expect(word()).toBe("One");
    expect(create).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "Why three?" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.save })));
    expect(create.mock.calls[0]?.[3]).toBe("Why three?");
    expect(screen.queryByRole("textbox", { name: t.note })).toBeNull();
    await press("n");
    await press("Escape");
    expect(screen.queryByRole("textbox", { name: t.note })).toBeNull();
    expect(dialog()).toBeTruthy();
  });

  it("changes the highlight that is already there instead of making another", async () => {
    const sentence = fakeSentence("One two three.", { marks: [{ id: "h1", start: 0, end: 14 }] });
    const { create, setColor } = await show({ sentences: [sentence], highlights: [highlight()] });
    await start();
    await press("4");
    expect(setColor).toHaveBeenCalledExactlyOnceWith("h1", "pink");
    expect(create).not.toHaveBeenCalled();
  });

  it("underlines the highlighted words in the color of the highlight", async () => {
    const sentence = fakeSentence("One two three.", { marks: [{ id: "h1", start: 4, end: 7 }] });
    await show({ sentences: [sentence], highlights: [highlight()] });
    await start();
    expect(screen.getByTestId("speed-word").dataset.highlight).toBeUndefined();
    await press(" ");
    await after(200);
    expect(screen.getByTestId("speed-word").dataset.highlight).toBe("green");
    await after(200);
    expect(screen.getByTestId("speed-word").dataset.highlight).toBeUndefined();
  });

  it("says why a highlight was not saved, over the reading", async () => {
    const { create } = await show();
    create.mockRejectedValue({ code: "store" });
    await start();
    await press("1");
    expect(within(dialog()!).getByRole("alert").textContent).not.toBe("");
  });
});
