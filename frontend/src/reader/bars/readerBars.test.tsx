import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookFormat, BookSummary, ReadingSettings } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { sampleMemory } from "../../dev/sampleMemory";
import { messages } from "../../i18n";
import { MemoryCenter } from "../../memory/MemoryCenter";
import { Reader } from "../Reader";
import type { BookViewControls, BookViewProps } from "../types";
import { CLICK_MS, DISMISS_MS, IDLE_MS } from "./barRules";

const t = messages("pt-BR");
const BOOK: BookSummary = { id: "b1", title: "The Salt Road", author: null, language: "en", format: "epub", status: "reading", progress: 0.1, lastOpenedAt: null, importedAt: 0, pageCount: null };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

let view: BookViewProps;
function View(props: BookViewProps) {
  view = props;
  return <div data-testid="view" tabIndex={0} />;
}

const memory = { ...sampleMemory(), getMemory: async () => ({ book: [], user: [], pending: [], userOn: true, noticeDue: true }) };

async function open(settings: Partial<ReadingSettings> = {}, format: BookFormat = "epub", around = (reader: ReactElement) => reader) {
  const controls = {
    goLeft: vi.fn(), goRight: vi.fn(), goTo: vi.fn(), goToPage: vi.fn(() => true), goToProgress: vi.fn(), goToPlace: vi.fn(),
    place: vi.fn(() => ({ cfi: "", segment: 1, offset: 40, quote: "" })),
    savePosition: vi.fn(async () => {}), show: vi.fn(), clearMark: vi.fn(), clearSelection: vi.fn(),
    focus: vi.fn(() => screen.getByTestId("view").focus()),
    nextHighlight: vi.fn(() => null),
  } satisfies BookViewControls;
  const backend = sampleBackend(0);
  render(around(<Reader backend={backend} book={{ ...BOOK, format }} language="pt-BR" t={t} settings={{ ...DEFAULT_READING_SETTINGS, ...settings }} onClose={() => {}} views={{ epub: View, txt: View, pdf: View }} engine={null} />));
  // jsdom has no layout: a window 800 tall.
  vi.spyOn(area(), "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 1000, 800));
  await act(async () => view.onReady([{ label: "One", href: "one" }], controls));
  act(() => view.onLocation({ progress: 0.4, chapter: "One", tocHref: "one", page: null, visible: { start: { segment: 1, offset: 40 }, end: { segment: 1, offset: 90 } } }));
  return { controls, backend };
}

const area = () => document.querySelector("[data-bars]") as HTMLElement;
const isFloating = () => area().dataset.bars === "floating";
const isHidden = () => isFloating() && area().hasAttribute("data-bars-hidden");
const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const key = (name: string, target: Element = document.body) => fireEvent.keyDown(target, { key: name });
const mouse = (y: number, x = 500) => act(() => view.onPointer?.(y, x));
const reading = async () => {
  await pass(IDLE_MS);
  expect(isHidden()).toBe(true);
};

describe("the bars of the reader", () => {
  it.each(["epub", "txt", "pdf"] as const)("show while the %s opens and 2 seconds more, and then only the book is there", async (format) => {
    await open({}, format);
    expect(isFloating()).toBe(true);
    expect(isHidden()).toBe(false);
    await pass(IDLE_MS - 1);
    expect(isHidden()).toBe(false);
    await pass(1);
    expect(isHidden()).toBe(true);
  });

  it("never draw the book again when they come and go", async () => {
    await open();
    const shown = view;
    await reading();
    await mouse(10);
    expect(isHidden()).toBe(false);
    await reading();
    expect(view).toBe(shown);
  });

  it.each([
    ["the arrow keys", () => key("ArrowRight")],
    ["a click on a side or the wheel in the book", () => act(() => view.onMoved?.())],
    ["the wheel over a PDF", () => fireEvent.wheel(screen.getByTestId("view"), { deltaY: 100 })],
    ["a key that scrolls", () => key("PageDown", screen.getByTestId("view"))],
  ])("hide at once with %s", async (_, turn) => {
    await open();
    expect(isHidden()).toBe(false);
    turn();
    expect(isHidden()).toBe(true);
  });

  it("come back with the mouse at the top or the bottom, not in the middle", async () => {
    await open();
    await reading();
    mouse(400);
    expect(isHidden()).toBe(true);
    mouse(60);
    expect(isHidden()).toBe(false);
    await reading();
    mouse(770);
    expect(isHidden()).toBe(false);
  });

  it("come and go with a click in the middle, and stay as they are with a double one", async () => {
    await open();
    await reading();
    act(() => view.onPageClick?.("single"));
    act(() => view.onPageClick?.("double"));
    await pass(CLICK_MS);
    expect(isHidden()).toBe(true);
    act(() => view.onPageClick?.("single"));
    await pass(CLICK_MS);
    expect(isHidden()).toBe(false);
    act(() => view.onPageClick?.("single"));
    await pass(CLICK_MS);
    expect(isHidden()).toBe(true);
  });

  it("come back with Tab, and with Escape once there is nothing left to close", async () => {
    await open();
    await reading();
    key("Tab");
    expect(isHidden()).toBe(false);
    await reading();
    key("Escape");
    expect(isHidden()).toBe(false);
  });

  it("stay in reach of the keyboard and of a screen reader while hidden", async () => {
    await open();
    await reading();
    for (const name of [t.library, t.searchBook, t.sidePanel]) {
      const hidden = button(name);
      expect(hidden.closest("[inert], [hidden]")).toBeNull();
      expect(hidden.tabIndex).toBe(0);
    }
  });

  it("stay while the keyboard is in them, and give it back to the book when the page turns", async () => {
    const { controls } = await open();
    await reading();
    key("Tab");
    act(() => button(t.searchBook).focus());
    await pass(IDLE_MS * 5);
    expect(isHidden()).toBe(false);
    key("ArrowRight", button(t.searchBook));
    expect(controls.focus).toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByTestId("view"));
    expect(isHidden()).toBe(true);
  });

  it("stay with the mouse over them", async () => {
    await open();
    fireEvent.pointerOver(button(t.searchBook));
    await pass(IDLE_MS * 5);
    key("ArrowRight");
    expect(isHidden()).toBe(false);
    fireEvent.pointerOver(screen.getByTestId("view"));
    await reading();
  });

  it("come with Ctrl+G and stay while its field is open", async () => {
    await open();
    await reading();
    await act(async () => void fireEvent.keyDown(document.body, { key: "g", ctrlKey: true }));
    expect(screen.getByRole("dialog", { name: t.goTo })).toBeTruthy();
    await pass(IDLE_MS * 5);
    expect(isHidden()).toBe(false);
  });

  it("leave the keyboard in the book after going to a page, and hide", async () => {
    const { controls } = await open();
    await act(async () => void fireEvent.keyDown(document.body, { key: "g", ctrlKey: true }));
    const field = screen.getByRole<HTMLInputElement>("textbox", { name: t.percentage });
    fireEvent.change(field, { target: { value: "50" } });
    await act(async () => void fireEvent.submit(field.form as HTMLFormElement));
    await pass(0);
    expect(controls.goToProgress).toHaveBeenCalledWith(0.5);
    expect(document.activeElement).toBe(screen.getByTestId("view"));
    await reading();
  });

  it("do not take the click that closes a menu for one of theirs", async () => {
    await open();
    await act(async () => void fireEvent.keyDown(document.body, { key: "g", ctrlKey: true }));
    await act(async () => void fireEvent.blur(window));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => view.onPageClick?.("single"));
    await pass(CLICK_MS);
    expect(isHidden()).toBe(false);
    await pass(DISMISS_MS);
  });

  it("stay under a window over the reader, as the memory of the AI, and hide after it closes", async () => {
    // jsdom has <dialog>, but not showModal().
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    const { backend } = await open({}, "epub", (reader) => <MemoryCenter backend={memory} bookId="b1" t={t} children={reader} />);
    expect(backend).toBeTruthy();
    await reading();
    // The card of the first time comes without the bars, and does not bring them.
    await act(async () => void fireEvent.click(button(t.memorySee)));
    expect(screen.getByRole("dialog", { name: t.memory })).toBeTruthy();
    expect(isHidden()).toBe(false);
    await pass(IDLE_MS * 5);
    expect(isHidden()).toBe(false);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: t.close }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await reading();
  });

  it("stay with an error until it is read", async () => {
    const { backend } = await open();
    vi.spyOn(backend, "setFullScreen").mockRejectedValue({ code: "storage_unavailable" });
    await reading();
    await act(async () => void fireEvent.keyDown(document.body, { key: "F11" }));
    expect(screen.getByRole("alert")).toBeTruthy();
    await pass(IDLE_MS * 5);
    expect(isHidden()).toBe(false);
    expect(isFloating()).toBe(true);
    fireEvent.click(within(screen.getByRole("alert").parentElement as HTMLElement).getByRole("button", { name: t.close }));
    expect(screen.queryByRole("alert")).toBeNull();
    await reading();
    // The same one again is news.
    await act(async () => void fireEvent.keyDown(document.body, { key: "F11" }));
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("leave the way while an area of the page is marked", async () => {
    await open({}, "pdf");
    act(() => view.onPicking?.(true));
    mouse(5);
    expect(isHidden()).toBe(true);
    act(() => view.onPicking?.(false));
    expect(isHidden()).toBe(false);
  });

  it("take their own space beside the search and Aa, and float again after", async () => {
    await open();
    fireEvent.click(button(t.searchBook));
    expect(isFloating()).toBe(false);
    expect(view.underBars).toBe(false);
    await pass(IDLE_MS * 5);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(isFloating()).toBe(true);
    expect(view.underBars).toBe(true);
    expect(isHidden()).toBe(false);
    await reading();
  });

  it("never hide when the user wants them always visible", async () => {
    await open({ barsAlwaysVisible: true });
    await pass(IDLE_MS * 5);
    key("ArrowRight");
    expect(isFloating()).toBe(false);
    expect(view.underBars).toBe(false);
  });

  it("obey the switch in Aa at once", async () => {
    const { backend } = await open();
    const save = vi.spyOn(backend, "setReadingSettings");
    fireEvent.click(button(t.readingSettings));
    fireEvent.click(screen.getByRole("tab", { name: t.tabBehavior }));
    fireEvent.click(screen.getByRole("switch", { name: t.barsAlwaysVisible }));
    expect(save).toHaveBeenLastCalledWith({ ...DEFAULT_READING_SETTINGS, barsAlwaysVisible: true });
    fireEvent.keyDown(document.body, { key: "Escape" });
    await pass(IDLE_MS * 5);
    expect(isFloating()).toBe(false);
  });
});
