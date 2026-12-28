// The palette over the whole app, with the fake backend, driven by the keyboard.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { Backend } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";
import { SHORTCUT_GROUPS } from "../keys";
import { messages } from "../i18n";
import type { BookViewControls, BookViewProps } from "../reader/types";

// The palette is what is tested: the book on screen is a fake with two chapters.
const view = vi.hoisted(() => ({ goTo: vi.fn(), focus: vi.fn() }));
vi.mock("../reader/views", async () => {
  const { useEffect } = await import("react");
  const controls = { goTo: view.goTo, focus: view.focus, clearMark: () => {}, place: () => null, show: () => {} } as unknown as BookViewControls;
  function View({ onReady }: BookViewProps) {
    useEffect(() => {
      onReady([{ label: "Capítulo um", href: "one", subitems: [{ label: "Seção dois", href: "two", page: "7" }] }], controls);
    }, [onReady]);
    return null;
  }
  return { BOOK_VIEWS: { epub: View, txt: View, pdf: View } };
});

const t = messages("pt-BR");

beforeEach(() => {
  // jsdom has <dialog>, but cannot open or close one.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  // jsdom has no layout.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function start(backend: Backend = sampleBackend(8)) {
  const view = render(<App backend={backend} />);
  await screen.findByRole("region", { name: "Livros" }, { timeout: 5000 });
  return { ...view, backend };
}

const press = (key: string, more: KeyboardEventInit = {}, on: Element | Window = window) =>
  act(async () => void fireEvent.keyDown(on, { key, ...more }));
const openPalette = () => press("k", { ctrlKey: true });
const palette = () => screen.queryByRole("dialog", { name: t.paletteTitle });
const field = () => screen.getByRole("combobox", { name: t.paletteTitle });
const type = (text: string) => act(async () => void fireEvent.change(field(), { target: { value: text } }));
// The library has <select> options of its own.
const options = () => within(screen.getByRole("listbox")).getAllByRole("option").map((option) => option.textContent);
const selected = () => within(screen.getByRole("listbox")).getByRole("option", { selected: true });
/** Types and runs the first thing found. */
async function choose(text: string) {
  await type(text);
  await press("Enter", {}, field());
}

describe("command palette in the library", () => {
  it("opens with Ctrl+K and closes with Esc or Ctrl+K", async () => {
    await start();
    await openPalette();
    expect(palette()).toBeTruthy();
    expect(document.activeElement).toBe(field());
    await press("Escape", {}, field());
    expect(palette()).toBeNull();
    await openPalette();
    await press("k", { ctrlKey: true }, field());
    expect(palette()).toBeNull();
  });

  it("offers only what works without a book", async () => {
    await start();
    await openPalette();
    expect(options()).toContain(t.cmdOpenBook);
    expect(options()).toContain(t.cmdLightTheme);
    expect(options()).not.toContain(t.cmdOpenNotes);
    expect(options()).not.toContain(t.cmdSearchBook);
  });

  it("moves through the list with the arrows, Home and End", async () => {
    await start();
    await openPalette();
    const first = selected();
    await press("ArrowDown", {}, field());
    expect(selected()).not.toBe(first);
    expect(field().getAttribute("aria-activedescendant")).toBe(selected().id);
    await press("ArrowUp", {}, field());
    await press("ArrowUp", {}, field());
    const last = selected();
    await press("Home", {}, field());
    expect(selected().textContent).toBe(first.textContent);
    await press("End", {}, field());
    expect(selected().textContent).toBe(last.textContent);
  });

  it("changes the theme", async () => {
    await start();
    await openPalette();
    await choose("tema claro");
    expect(palette()).toBeNull();
    expect(document.documentElement.dataset.theme).toBe("readyomu-light");
  });

  it("goes to the theme of the brand and back, and offers it only from another one", async () => {
    await start();
    await openPalette();
    expect(options()).not.toContain("Usar o tema ReadYomu");
    await choose("tema claro");
    await openPalette();
    await choose("tema readyomu");
    expect(document.documentElement.dataset.theme).toBe("readyomu-navy");
    await openPalette();
    await choose("tema claro");
    expect(document.documentElement.dataset.theme).toBe("readyomu-light");
  });

  it("takes the blue theme as a dark one", async () => {
    const backend = sampleBackend(8);
    await backend.setUiTheme("blue");
    await start(backend);
    await openPalette();
    await choose("tema claro");
    expect(document.documentElement.dataset.theme).toBe("readyomu-light");
  });

  it("offers the opposite of what is on the screen when the theme is the one of the system", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    const backend = sampleBackend(8);
    await backend.setUiTheme("system");
    await start(backend);
    await openPalette();
    expect(options()).not.toContain(t.cmdLightTheme);
    await choose("tema escuro");
    expect(document.documentElement.dataset.theme).toBe("readyomu-dark");
  });

  it("goes to the settings", async () => {
    await start();
    await openPalette();
    await choose("configuracoes");
    expect(screen.getByRole("heading", { name: t.settings })).toBeTruthy();
  });

  it("opens a book found by its title, and another from the reader", async () => {
    const backend = sampleBackend(8);
    const [first, second] = await backend.listBooks();
    await start(backend);
    await openPalette();
    await choose(first!.title);
    expect(await screen.findByRole("heading", { level: 1, name: first!.title })).toBeTruthy();
    await openPalette();
    await choose(second!.title);
    expect(await screen.findByRole("heading", { level: 1, name: second!.title })).toBeTruthy();
  });

  it("stays open and says why when the book cannot be opened", async () => {
    const backend = sampleBackend(8);
    const [first] = await backend.listBooks();
    await start({ ...backend, openBook: () => Promise.reject({ code: "book_file_missing" }) });
    await openPalette();
    await choose(first!.title);
    expect(within(palette()!).getByRole("alert").textContent).toBe(t.errorBookFileMissing);
  });

  it("undoes the opening of a book given up with Esc", async () => {
    const backend = sampleBackend(8);
    const [first] = await backend.listBooks();
    let answer = () => {};
    const closed = vi.fn(async () => {});
    await start({ ...backend, closeBook: closed, openBook: () => new Promise((resolve) => (answer = () => resolve(first!))) });
    await openPalette();
    await choose(first!.title);
    await press("Escape", {}, field());
    await act(async () => answer());
    expect(closed).toHaveBeenCalledExactlyOnceWith(first!.id);
    expect(screen.queryByRole("heading", { level: 1, name: first!.title })).toBeNull();
  });

  it("does not cover another dialog", async () => {
    await start();
    const other = document.body.appendChild(document.createElement("dialog"));
    other.setAttribute("open", "");
    await openPalette();
    expect(palette()).toBeNull();
    other.remove();
  });
});

describe("command palette in the reader", () => {
  async function read(backend: Backend = sampleBackend(8)) {
    const [book] = await backend.listBooks();
    await start(backend);
    await openPalette();
    await choose(book!.title);
    return book!;
  }

  it("shows the notes and the chat", async () => {
    await read();
    await openPalette();
    await choose(t.cmdOpenNotes);
    expect(screen.getByRole("tab", { name: new RegExp(t.tabHighlights), selected: true })).toBeTruthy();
    await openPalette();
    await choose(t.cmdOpenChat);
    expect(screen.getByRole("tab", { name: t.tabAi, selected: true })).toBeTruthy();
  });

  it("goes to a chapter, from the list of chapters or by its name", async () => {
    await read();
    await openPalette();
    await choose(t.cmdChapter);
    expect(options()).toEqual(["Capítulo um", `Seção dois${t.page} 7`]);
    await press("ArrowDown", {}, field());
    await press("Enter", {}, field());
    expect(view.goTo).toHaveBeenLastCalledWith("two");
    expect(view.focus).toHaveBeenCalled();
    await openPalette();
    await choose("capitulo um");
    expect(view.goTo).toHaveBeenLastCalledWith("one");
  });

  it("gives no book to the AI tools when the reader closed before an abandoned opening ended", async () => {
    const backend = sampleBackend(8);
    const [first, second] = await backend.listBooks();
    let answer = () => {};
    const closed = vi.fn(async () => {});
    const opened = vi.fn((id: string) => (id === second!.id ? new Promise<typeof first & {}>((resolve) => (answer = () => resolve(second!))) : backend.openBook(id)));
    await read({ ...backend, openBook: opened, closeBook: closed });
    await openPalette();
    await choose(second!.title);
    await press("Escape", {}, field());
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.library })));
    opened.mockClear();
    await act(async () => answer());
    expect(opened).not.toHaveBeenCalled();
    expect(closed).toHaveBeenLastCalledWith(second!.id);
  });

  it("searches the book for what was typed", async () => {
    const backend = sampleBackend(8);
    const searched = vi.spyOn(backend, "searchBook");
    const book = await read(backend);
    await openPalette();
    await type("zzz");
    await press("Enter", {}, field());
    expect(searched).toHaveBeenLastCalledWith(book.id, "zzz", null);
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("zzz");
  });

  it("opens the settings, leaving the book", async () => {
    const backend = sampleBackend(8);
    const closed = vi.spyOn(backend, "closeBook");
    const book = await read(backend);
    await openPalette();
    await choose(t.settings);
    expect(closed).toHaveBeenCalledWith(book.id);
    expect(screen.getByRole("heading", { name: t.settings })).toBeTruthy();
  });

  it("keeps the reader's keys from acting while it is open", async () => {
    await read();
    await openPalette();
    await press("f", { ctrlKey: true }, field());
    expect(screen.queryByRole("searchbox")).toBeNull();
    await press("Escape", {}, field());
    expect(palette()).toBeNull();
  });
});

describe("shortcuts screen", () => {
  it("lists every shortcut of the table, and closes with Ctrl+/", async () => {
    await start();
    await press("/", { ctrlKey: true });
    const dialog = screen.getByRole("dialog", { name: t.shortcutsTitle });
    for (const group of SHORTCUT_GROUPS) for (const item of group.items) expect(within(dialog).getByText(t[item.label], { selector: "dt" })).toBeTruthy();
    await press("/", { ctrlKey: true }, dialog);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is also a command of the palette", async () => {
    await start();
    await openPalette();
    await choose(t.shortcutsTitle);
    expect(screen.getByRole("dialog", { name: t.shortcutsTitle })).toBeTruthy();
  });
});
