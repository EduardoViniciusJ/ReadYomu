import { StrictMode, useEffect } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import type { Backend, BookSummary, HighlightPlace, PassageRequest } from "../../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { protectPage } from "../epub/protect";
import { Reader } from "../Reader";
import { fakeSpeech } from "../speech/fakeSpeech";
import { fakeSentence, fakeSource } from "../speed/fakeSpeed";
import { chooseTool, closeTools, openTools } from "../testTools";
import type { BookSelection, BookViewControls, BookViewProps, TocItem } from "../types";
import type { SideId } from "./useBookSide";

const t = messages("en");
const book: BookSummary = { id: "b1", title: "Maths", author: null, language: "en", format: "epub", status: "reading", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null };
const toc: TocItem[] = [
  { label: "Two", href: "two" },
  { label: "Five", href: "five" },
];
const place: HighlightPlace = { segment: 4, offset: 10, anchor: { cfi: "epubcfi(/6/4)" }, quote: "a sum", prefix: "", suffix: "" } as unknown as HighlightPlace;
const selection = (quote = "a sum"): BookSelection => ({ place: { ...place, quote }, text: quote, rect: new DOMRect(10, 10, 20, 10) });

function fakeControls(segment: number) {
  return {
    goLeft: vi.fn(), goRight: vi.fn(), goTo: vi.fn(), goToPage: vi.fn(() => true), goToProgress: vi.fn(), goToPlace: vi.fn(), zoom: vi.fn(),
    place: vi.fn(() => ({ cfi: `epubcfi(/6/${segment})`, segment, offset: 40, quote: "text" })),
    savePosition: vi.fn(async () => {}), show: vi.fn(), clearMark: vi.fn(), clearSelection: vi.fn(), focus: vi.fn(), nextHighlight: vi.fn(() => null),
    speech: { open: vi.fn(() => ({ next: async () => ({ text: `Side ${segment}.`, show: vi.fn(), follow: vi.fn() }), clear: vi.fn() })) },
  } satisfies BookViewControls;
}

/** A reader whose two views the test drives by hand. */
async function open({ shown = book, width = 1200, backend = sampleBackend(0) } = {}) {
  vi.stubGlobal("innerWidth", width);
  // The board needs one; jsdom has none.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const controls: Record<SideId, ReturnType<typeof fakeControls>> = { first: fakeControls(5), second: fakeControls(2) };
  const props: Partial<Record<SideId, BookViewProps>> = {};
  const mounted: Record<SideId, number> = { first: 0, second: 0 };
  const sideOf = (given: BookViewProps): SideId => (given.backend === backend ? "first" : "second");
  function View(given: BookViewProps) {
    const id = sideOf(given);
    props[id] = given;
    useEffect(() => {
      mounted[id]++;
      return () => void (mounted[id] = mounted[id] - 1);
    }, [id]);
    return <button type="button">{`page of ${id}`}</button>;
  }
  const speech = fakeSpeech();
  const opens = vi.fn();
  const Counted = (given: BookViewProps) => {
    const id = sideOf(given);
    useEffect(() => void opens(id), [id]);
    return <View {...given} />;
  };
  render(<Reader backend={backend} book={shown} language="en" t={t} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={{ epub: Counted, txt: Counted, pdf: Counted }} engine={speech.engine} />);
  const view = (id: SideId) => props[id] ?? expect.fail(`${id} is not open`);
  const ready = (id: SideId) => act(async () => view(id).onReady(toc, controls[id]));
  const move = (id: SideId, segment: number, progress: number, label = "Five") =>
    act(async () => view(id).onLocation({ progress, chapter: label, tocHref: label.toLowerCase(), page: null, visible: { start: { segment, offset: 0 }, end: { segment, offset: 90 } } }));
  await ready("first");
  await move("first", 5, 0.5);
  const split = async () => {
    await chooseTool(t.splitScreen);
    await ready("second");
    await move("second", 2, 0.2, "Two");
  };
  return { backend, controls, view, ready, move, split, opens, mounted, speech };
}

const side = (id: SideId) => document.querySelector<HTMLElement>(`[data-side=${id}]`);
const click = (id: SideId) => fireEvent.pointerDown(screen.getByText(`page of ${id}`));
const isActive = (id: SideId) => side(id)?.dataset.active === "true";
const press = (key: string, more = {}) => fireEvent.keyDown(window, { key, ...more });

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("opening and closing", () => {
  it("opens the book again beside the reading, which does not open again, and closes only the second", async () => {
    const { split, opens, controls } = await open();
    await split();
    expect(isActive("second")).toBe(true);
    expect(opens.mock.calls).toEqual([["first"], ["second"]]);
    fireEvent.click(screen.getByRole("button", { name: t.closeSide }));
    expect(side("second")).toBeNull();
    expect(isActive("first")).toBe(true);
    expect(controls.first.focus).toHaveBeenCalled();
    expect(opens.mock.calls).toEqual([["first"], ["second"]]);
    expect(controls.first.goToPlace).not.toHaveBeenCalled();
  });

  it("closes from the menu too, and opens again", async () => {
    const { split, opens } = await open();
    await split();
    await chooseTool(t.splitScreen);
    expect(side("second")).toBeNull();
    await split();
    expect(isActive("second")).toBe(true);
    expect(opens.mock.calls.flat()).toEqual(["first", "second", "second"]);
  });

  it("is instead of the canvas, and the canvas instead of it", async () => {
    const { split } = await open();
    await split();
    await chooseTool(t.bookCanvas);
    expect(side("second")).toBeNull();
    // The board inside has the same name, once it loads.
    expect(screen.getAllByRole("region", { name: t.canvas })).not.toHaveLength(0);
    await split();
    expect(screen.queryAllByRole("region", { name: t.canvas })).toHaveLength(0);
    expect(side("second")).toBeTruthy();
  });

  it("works in strict mode", async () => {
    const backend = sampleBackend(0);
    const View = () => null;
    render(<StrictMode><Reader backend={backend} book={book} language="en" t={t} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={{ epub: View, txt: View, pdf: View }} /></StrictMode>);
    await chooseTool(t.splitScreen);
    expect(isActive("second")).toBe(true);
  });
});

describe("the active side", () => {
  it("is the one clicked last, and F6 goes to the other", async () => {
    const { split, controls } = await open();
    press("F6");
    expect(isActive("first")).toBe(true);
    await split();
    click("first");
    expect([isActive("first"), isActive("second")]).toEqual([true, false]);
    controls.second.focus.mockClear();
    press("F6");
    expect(isActive("second")).toBe(true);
    expect(controls.second.focus).toHaveBeenCalledOnce();
    press("F6");
    expect(isActive("first")).toBe(true);
  });

  it("does not change under an open menu, nor when the second side is slow to open", async () => {
    const { ready, controls } = await open();
    await chooseTool(t.splitScreen);
    click("first");
    await ready("second");
    expect(controls.second.focus).not.toHaveBeenCalled();
    expect(isActive("first")).toBe(true);
    await openTools();
    press("F6");
    expect(isActive("first")).toBe(true);
    await closeTools();
    press("F6");
    expect(isActive("second")).toBe(true);
  });

  it("is also the one moved, selected in or clicked in the frame of the book", async () => {
    const { split, view } = await open();
    await split();
    act(() => view("first").onMoved?.());
    expect(isActive("first")).toBe(true);
    act(() => view("second").onSelection(selection()));
    expect(isActive("second")).toBe(true);
    act(() => view("first").onPageClick?.("single"));
    expect(isActive("first")).toBe(true);
    // Only told where it is: the user did nothing there.
    act(() => view("second").onSelection(null));
    expect(isActive("first")).toBe(true);
  });

  it("gets the keys, the contents, the bookmark and the way back", async () => {
    const { split, controls, backend } = await open();
    const add = vi.spyOn(backend, "addBookmark");
    await split();
    press("ArrowRight");
    expect(controls.second.goRight).toHaveBeenCalledOnce();
    expect(controls.first.goRight).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.sidePanel }));
    fireEvent.click(within(screen.getByRole("tabpanel", { name: t.tabToc })).getByRole("button", { name: "Two" }));
    expect(controls.second.goTo).toHaveBeenCalledExactlyOnceWith("two");
    expect(controls.first.goTo).not.toHaveBeenCalled();
    await act(async () => void press("d", { ctrlKey: true }));
    expect(add).toHaveBeenLastCalledWith("b1", expect.objectContaining({ segment: 2 }));
    click("first");
    press("ArrowLeft");
    expect(controls.first.goLeft).toHaveBeenCalledOnce();
    expect(controls.second.goLeft).not.toHaveBeenCalled();
    // The jump was in the other side: this one has nowhere to go back to.
    press("ArrowLeft", { altKey: true });
    expect(controls.first.goToPlace).not.toHaveBeenCalled();
  });

  it("shows its chapter and progress", async () => {
    const { split } = await open();
    await split();
    expect(screen.getByText("Two", { selector: "header p" })).toBeTruthy();
    expect(screen.getByRole("status", { name: t.progress }).textContent).toBe("20%");
    click("first");
    expect(screen.getByRole("status", { name: t.progress }).textContent).toBe("50%");
  });
});

describe("the reading", () => {
  it("is the first side: only it is marked as read until here", async () => {
    const { split, controls, backend } = await open();
    const mark = vi.spyOn(backend, "markReadUntilHere");
    await split();
    controls.first.savePosition.mockClear();
    await chooseTool(t.readUntilHere);
    await waitFor(() => expect(mark).toHaveBeenCalledExactlyOnceWith("b1"));
    expect(controls.first.savePosition).toHaveBeenCalled();
    expect(controls.second.savePosition).not.toHaveBeenCalled();
  });

  it("reaches the disk as soon as the user goes to the other side", async () => {
    const { split, controls } = await open();
    await split();
    click("first");
    controls.first.savePosition.mockClear();
    click("second");
    // At once: the app may close right after.
    expect(controls.first.savePosition).toHaveBeenCalled();
  });
});

describe("what the AI sees", () => {
  it("is the active side, told after the place of the reading was saved", async () => {
    const { split, backend, controls, move } = await open();
    const steps: string[] = [];
    controls.first.savePosition.mockImplementation(async () => void steps.push("saved"));
    vi.spyOn(backend, "showSide").mockImplementation(async (_, start) => void steps.push(`shown ${start.segment}`));
    await split();
    await waitFor(() => expect(steps.at(-1)).toBe("shown 2"));
    // The voice turns the page of the other side: what is active is still what shows.
    await move("first", 6, 0.6);
    await waitFor(() => expect(steps.slice(-2)).toEqual(["saved", "shown 2"]));
    click("first");
    await waitFor(() => expect(steps.at(-1)).toBe("shown 6"));
    press("F6");
    await waitFor(() => expect(steps.at(-1)).toBe("shown 2"));
    fireEvent.click(screen.getByRole("button", { name: t.closeSide }));
    await waitFor(() => expect(steps.at(-1)).toBe("shown 6"));
  });

  it("is not told apart from the reading in a book that is not split", async () => {
    const { backend, move } = await open();
    const show = vi.spyOn(backend, "showSide");
    await move("first", 7, 0.7);
    expect(show).not.toHaveBeenCalled();
  });
});

describe("selecting", () => {
  it("takes away the selection and the menu of the other side", async () => {
    const { split, view, controls } = await open();
    await split();
    act(() => view("second").onSelection(selection()));
    expect(screen.getByRole("dialog", { name: t.highlightMenu })).toBeTruthy();
    click("first");
    expect(screen.queryByRole("dialog", { name: t.highlightMenu })).toBeNull();
    expect(controls.second.clearSelection).toHaveBeenCalled();
    act(() => view("first").onSelection(selection()));
    // The one that was cleared tells it late.
    act(() => view("second").onSelection(null));
    expect(screen.getByRole("dialog", { name: t.highlightMenu })).toBeTruthy();
  });

  it("does not take away the only selection of the page, in a PDF", async () => {
    const { split, view, controls } = await open({ shown: { ...book, format: "pdf" } });
    await split();
    controls.second.clearSelection.mockClear();
    act(() => view("first").onSelection(selection()));
    expect(controls.second.clearSelection).not.toHaveBeenCalled();
  });

  it("shows a new highlight in both sides", async () => {
    const { split, view } = await open();
    await split();
    act(() => view("second").onSelection(selection()));
    await act(async () => void press("1"));
    await waitFor(() => expect(view("first").highlights).toHaveLength(1));
    expect(view("second").highlights).toEqual(view("first").highlights);
  });
});

describe("a note being written", () => {
  const write = async () => {
    press("m", { ctrlKey: true });
    const field = await screen.findByRole("textbox", { name: t.note });
    fireEvent.change(field, { target: { value: "do not lose me" } });
  };
  const written = () => (screen.queryByRole("textbox", { name: t.note }) as HTMLTextAreaElement | null)?.value;

  it("stays when the user goes to the other side, closes it or opens the canvas", async () => {
    const { split } = await open();
    await split();
    await write();
    click("first");
    expect(isActive("first")).toBe(true);
    expect(written()).toBe("do not lose me");
    fireEvent.click(screen.getByRole("button", { name: t.closeSide }));
    expect(side("second")).toBeNull();
    expect(written()).toBe("do not lose me");
    await chooseTool(t.bookCanvas);
    expect(written()).toBe("do not lose me");
  });

  it("keeps the focus when F6 is pressed in it", async () => {
    const { split } = await open();
    await split();
    await write();
    fireEvent.keyDown(screen.getByRole("textbox", { name: t.note }), { key: "F6" });
    expect(isActive("second")).toBe(true);
  });
});

describe("reading aloud", () => {
  it("goes on in its side while the user moves in the other", async () => {
    const { split, view, speech, controls } = await open();
    await chooseTool(t.readAloud);
    expect(speech.last().text).toBe("Side 5.");
    await split();
    speech.synth.cancel.mockClear();
    act(() => view("second").onMoved?.());
    press("ArrowRight");
    expect(controls.second.goRight).toHaveBeenCalled();
    expect(speech.synth.cancel).not.toHaveBeenCalled();
    act(() => view("first").onMoved?.());
    expect(speech.synth.cancel).toHaveBeenCalled();
  });

  it("stops when its side closes", async () => {
    const { split, speech } = await open();
    await split();
    await chooseTool(t.readAloud);
    expect(speech.last().text).toBe("Side 2.");
    speech.synth.cancel.mockClear();
    fireEvent.click(screen.getByRole("button", { name: t.closeSide }));
    expect(speech.synth.cancel).toHaveBeenCalled();
  });
});

it("saves once a highlight that both sides find in another place", async () => {
  const { split, view, backend } = await open();
  await split();
  const move = vi.spyOn(backend, "moveHighlight").mockImplementation(async (id) => ({ ...place, id }) as never);
  await act(async () => {
    view("first").onHighlightMoved("h", place);
    view("second").onHighlightMoved("h", place);
  });
  expect(move).toHaveBeenCalledOnce();
  await act(async () => view("first").onHighlightMoved("h", place));
  expect(move).toHaveBeenCalledTimes(2);
});

it("shows one side at a time in a narrow window, and both again in a wide one", async () => {
  const { split, opens } = await open({ width: 700 });
  await split();
  const inert = () => [side("first"), side("second")].map((one) => one?.hasAttribute("inert"));
  expect(inert()).toEqual([true, false]);
  const group = within(screen.getByRole("group", { name: t.splitScreen }));
  expect(group.getByRole("button", { name: t.sideLookup }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(group.getByRole("button", { name: t.sideReading }));
  expect(inert()).toEqual([false, true]);
  vi.stubGlobal("innerWidth", 1200);
  act(() => void fireEvent(window, new Event("resize")));
  expect(inert()).toEqual([false, false]);
  expect(screen.getByRole("separator", { name: t.resizeSide }).getAttribute("aria-valuenow")).toBe("600");
  expect(opens.mock.calls).toEqual([["first"], ["second"]]);
});

describe("the keyboard", () => {
  it("goes to a side that can already take it, in a narrow window", async () => {
    const { split, controls } = await open({ width: 700 });
    await split();
    const wasInert: Partial<Record<SideId, boolean>> = {};
    for (const id of ["first", "second"] as const) controls[id].focus.mockImplementation(() => void (wasInert[id] = side(id)?.hasAttribute("inert")));
    press("F6");
    press("F6");
    expect(wasInert).toEqual({ first: false, second: false });
    delete wasInert.first;
    fireEvent.click(screen.getByRole("button", { name: t.closeSide }));
    expect(wasInert.first).toBe(false);
  });
});

describe("speed reading", () => {
  it("starts in the side in use, not where it was in the other one", async () => {
    const { split, controls, view } = await open();
    const speeds = { first: fakeSource([fakeSentence("Five.")]), second: fakeSource([fakeSentence("Two.")]) };
    await act(async () => view("first").onReady(toc, { ...controls.first, speed: speeds.first.source }));
    const word = async () => {
      await chooseTool(t.speedReading);
      const shown = (await screen.findByTestId("speed-word")).textContent;
      await act(async () => void press("Escape"));
      return shown;
    };
    expect(await word()).toBe("Five.");
    await split();
    await act(async () => view("second").onReady(toc, { ...controls.second, speed: speeds.second.source }));
    expect(await word()).toBe("Two.");
    await chooseTool(t.splitScreen);
    expect(await word()).toBe("Five.");
  });
});

describe("the time left", () => {
  it("is at the pace of the reading, whatever side shows", async () => {
    const backend = sampleBackend(0);
    const stats = await backend.getReadingStats();
    // Half of the book in an hour: two hours for all of it.
    vi.spyOn(backend, "getReadingStats").mockResolvedValue({ ...stats, books: [{ bookId: "b1", secondsLeft: 3600 }] as unknown as typeof stats.books });
    const { split, view } = await open({ backend });
    const at = (id: SideId, segment: number, progress: number, chapterEnd: number) =>
      act(async () => view(id).onLocation({ progress, chapterEnd, chapter: `C${segment}`, tocHref: `c${segment}`, page: null, visible: { start: { segment, offset: 0 }, end: { segment, offset: 90 } } }));
    await at("first", 5, 0.5, 0.6);
    await split();
    await at("second", 2, 0.2, 0.3);
    await waitFor(() => expect(screen.getByText(new RegExp(t.timeLeft)).textContent).toContain("12 min"));
  });

  it("is not reading while the second side is in use", async () => {
    vi.useFakeTimers();
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    try {
      const backend = sampleBackend(0);
      const record = vi.spyOn(backend, "recordReading");
      const pass = (seconds: number) => act(async () => void (await vi.advanceTimersByTimeAsync(seconds * 1000)));
      render(<App backend={backend} startBook={book} />);
      await pass(1);
      const words = messages((await backend.getState()).uiLanguage);
      await chooseTool(words.splitScreen);
      expect(isActive("second")).toBe(true);
      record.mockClear();
      await pass(90);
      expect(record).not.toHaveBeenCalled();
      press("F6");
      await pass(31);
      expect(record).toHaveBeenCalledWith("b1", 30);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });
});

it("shows the bars again when the second side closes while an area was being marked", async () => {
  const { split, view } = await open({ shown: { ...book, format: "pdf" } });
  await split();
  act(() => view("second").onPicking?.(true));
  fireEvent.click(screen.getByRole("button", { name: t.closeSide }));
  press("Tab");
  expect(document.querySelector("[data-bars-hidden]")).toBeNull();
});

it("finds what the AI wants to highlight while the second side opens", async () => {
  const backend = sampleBackend(0);
  let ask: Parameters<Backend["subscribePassages"]>[0] = () => {};
  vi.spyOn(backend, "subscribePassages").mockImplementation(async (listener) => {
    ask = listener;
    return () => {};
  });
  const answer = vi.spyOn(backend, "placePassage").mockResolvedValue(undefined);
  const { controls, view } = await open({ backend });
  await act(async () => view("first").onReady(toc, { ...controls.first, locate: async () => place }));
  await chooseTool(t.splitScreen);
  const request: PassageRequest = { requestId: "r1", bookId: "b1", waitMs: 10_000, parts: [], prefix: "", suffix: "" };
  await act(async () => ask(request));
  await waitFor(() => expect(answer).toHaveBeenCalledExactlyOnceWith("r1", place));
});

it("forgets that the second side did not open once it closes", async () => {
  const { view } = await open();
  await chooseTool(t.splitScreen);
  act(() => view("second").onError("errorBookNotOpened"));
  expect(screen.getByText(t.errorBookNotOpened)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: t.closeSide }));
  expect(screen.queryByText(t.errorBookNotOpened)).toBeNull();
  await chooseTool(t.splitScreen);
  expect(screen.queryByText(t.errorBookNotOpened)).toBeNull();
});

it("goes back in the side under the mouse, also from the frame of the book", async () => {
  const { split, controls } = await open();
  await split();
  fireEvent.click(screen.getByRole("button", { name: t.sidePanel }));
  fireEvent.click(within(screen.getByRole("tabpanel", { name: t.tabToc })).getByRole("button", { name: "Two" }));
  const frame = document.createElement("iframe");
  side("first")?.append(frame);
  const page = frame.contentDocument ?? expect.fail("no page");
  protectPage(page);
  for (const type of ["mousedown", "mouseup"]) act(() => void page.body.dispatchEvent(new MouseEvent(type, { button: 3, bubbles: true, cancelable: true })));
  expect(isActive("first")).toBe(true);
  expect(controls.second.goToPlace).not.toHaveBeenCalled();
});
