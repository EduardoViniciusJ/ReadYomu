import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookNote, Highlight } from "../../contracts";
import { sampleAnnotations } from "../../dev/sampleAnnotations";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { messages } from "../../i18n";
import { Reader } from "../Reader";
import type { BookPlace, BookViewControls, BookViewProps } from "../types";
import { highlight } from "./testHighlight";

const t = messages("pt-BR");
const first = highlight("first", { segment: 0, offset: 10, color: "yellow" });
const second = highlight("second", { segment: 2, offset: 0, color: "green" });
const third = highlight("third", { segment: 5, offset: 7, color: "yellow" });
const note: BookNote = { id: "n1", segment: 4, offset: 0, anchor: { cfi: "epubcfi(n1)" }, body: "n", source: "user", chapter: null, page: null, createdAt: 0, updatedAt: 0 };

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open(highlights: Highlight[] = [first, second, third], notes: BookNote[] = []) {
  const backend: Backend = { ...sampleBackend(0), ...sampleAnnotations(highlights, notes) };
  let here = 1;
  const controls = {
    goLeft: vi.fn(),
    goRight: vi.fn(),
    goToPlace: vi.fn(),
    // The history of places asks for it on every arrival.
    place: vi.fn((): BookPlace => ({ segment: here, offset: 0, cfi: "", quote: "" })),
    clearSelection: vi.fn(),
    clearMark: vi.fn(),
    focus: vi.fn(),
    nextHighlight: vi.fn(() => null),
    showHighlight: vi.fn(),
    progressOf: vi.fn(async (places: { segment: number }[]) => places.map(({ segment }) => segment / 10)),
  };
  let props = null as BookViewProps | null;
  const View = (next: BookViewProps) => {
    props = next;
    return null;
  };
  const book = { id: "b1", title: "T", author: null, language: null, format: "epub", status: "reading", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null } as const;
  render(<Reader backend={backend} book={book} language="pt-BR" t={t} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={{ epub: View, txt: View, pdf: View }} />);
  const view = () => props as BookViewProps;
  await act(async () => view().onReady([], controls as unknown as BookViewControls));
  /** The book stops on the screen that goes from the start to the end of a segment. */
  const at = (segment: number) =>
    act(async () => (here = segment) && view().onLocation({ progress: segment / 10, chapter: null, tocHref: null, page: null, visible: { start: { segment, offset: 0 }, end: { segment, offset: 100 } } }));
  await at(1);
  return { controls, view, at };
}

const key = (name: string, target: Element = document.body) => act(async () => void fireEvent.keyDown(target, { key: name }));
const count = () => screen.getByRole("status", { name: "Destaque" }).firstElementChild?.textContent;
const click = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const shown = (controls: { showHighlight: ReturnType<typeof vi.fn> }) => controls.showHighlight.mock.calls.map(([one]) => (one as Highlight).id);
const marks = () => [...document.querySelectorAll("[data-mark]")].map((mark) => mark.getAttribute("aria-label"));

describe("] and [", () => {
  it("go through the whole book from where the reader is, and round", async () => {
    const { controls } = await open();
    expect(count()).toBe("3 destaques");
    await key("]");
    expect(count()).toBe("Destaque 2 de 3");
    await key("]");
    await key("]");
    expect(count()).toBe("Destaque 1 de 3");
    await key("[");
    expect(shown(controls)).toEqual(["second", "third", "first", "third"]);
  });

  it("start from the screen again once the reader leaves the one jumped to", async () => {
    const { controls, at } = await open();
    await key("]");
    await at(2);
    await at(4);
    expect(count()).toBe("3 destaques");
    await key("[");
    expect(shown(controls)).toEqual(["second", "second"]);
  });

  it("forget the current one when the reader moves by hand", async () => {
    const { view } = await open();
    await key("]");
    await act(async () => view().onMoved?.());
    expect(count()).toBe("3 destaques");
  });

  it("are only text in a field, and the book stays", async () => {
    const { controls } = await open();
    const field = document.body.appendChild(document.createElement("textarea"));
    await key("]", field);
    await key("[", field);
    field.remove();
    expect(controls.showHighlight).not.toHaveBeenCalled();
  });

  it("leave Ctrl+H to the highlights on screen", async () => {
    const { controls } = await open();
    await act(async () => void fireEvent.keyDown(document.body, { key: "h", ctrlKey: true }));
    expect(controls.nextHighlight).toHaveBeenCalledOnce();
    expect(controls.showHighlight).not.toHaveBeenCalled();
  });
});

describe("going back", () => {
  const back = () => screen.getByRole<HTMLButtonElement>("button", { name: t.placeBack });

  it("returns from the mark of a highlight", async () => {
    const { controls, at } = await open();
    await click("Destaque: third");
    await at(7);
    expect(back().disabled).toBe(false);
    await click(t.placeBack);
    expect(controls.goToPlace).toHaveBeenCalledExactlyOnceWith({ segment: 1, offset: 0, cfi: "" });
  });

  it("does not keep the ones gone through with ] and [", async () => {
    const { at } = await open();
    await key("]");
    await at(4);
    await key("[");
    await at(2);
    expect(back().disabled).toBe(true);
  });
});

describe("the footer", () => {
  it("goes with its arrows and filters by color", async () => {
    const { controls } = await open();
    await click(t.filterByColor);
    await act(async () => void fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: t.colorYellow })));
    expect(count()).toBe("2 destaques");
    await click(t.nextHighlight);
    await click(t.previousHighlight);
    expect(shown(controls)).toEqual(["third", "first"]);
    expect(count()).toBe("Destaque 1 de 2");
  });

  it("has no counter in a book with no highlights", async () => {
    await open([], [note]);
    expect(screen.queryByRole("status", { name: "Destaque" })).toBeNull();
  });
});

describe("the marks of the bar", () => {
  it("name each kind and take the reader there", async () => {
    const { controls } = await open([first, second], [note]);
    expect(marks()).toEqual(["Destaque: first", "Destaque: second", "Nota"]);
    await click("Destaque: first");
    await click("Nota");
    expect(shown(controls)).toEqual(["first"]);
    expect(controls.goToPlace).toHaveBeenCalledExactlyOnceWith({ segment: 4, offset: 0, cfi: "epubcfi(n1)" });
    expect(screen.getByRole("button", { name: "Nota" }).tabIndex).toBe(-1);
  });

  it("keep the notes when a color filters the highlights", async () => {
    await open([first, second], [note]);
    await click(t.filterByColor);
    await act(async () => void fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: t.colorGreen })));
    expect(marks()).toEqual(["Destaque: second", "Nota"]);
  });
});
