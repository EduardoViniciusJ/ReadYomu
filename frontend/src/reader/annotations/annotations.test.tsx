import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookFormat, BookNote, ColorNames, Highlight, HighlightPlace } from "../../contracts";
import { sampleAnnotations } from "../../dev/sampleAnnotations";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../../dev/sampleBackend";
import { sampleColorNames } from "../../dev/sampleColorNames";
import { messages } from "../../i18n";
import { Reader } from "../Reader";
import type { BookViewControls, BookViewProps } from "../types";
import { ColorNamesProvider } from "./ColorNames";
import { useAnnotations } from "./useAnnotations";
import { chooseTool } from "../testTools";

const t = messages("pt-BR");
const rect = { left: 100, top: 100, width: 80, height: 20, right: 180, bottom: 120 } as DOMRect;
const place: HighlightPlace = { segment: 1, offset: 4, anchor: { cfi: "epubcfi(/6/4!/4/2,/1:4,/1:9)" }, quote: "coração", prefix: "o ", suffix: " 😀" };
const saved: Highlight = { ...place, id: "h1", color: "green", note: null, orphan: false, source: "user", chapter: null, page: null, createdAt: 0, updatedAt: 0 };
const note: BookNote = { id: "n1", segment: 1, offset: 0, anchor: { cfi: "epubcfi(/6/4)" }, body: "solta <b>x</b>", source: "user", chapter: null, page: null, createdAt: 0, updatedAt: 0 };

beforeEach(() => {
  // jsdom has no layout, and no DOMRect.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("DOMRect", class { constructor(public x = 0, public y = 0, public width = 0, public height = 0) {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open({ highlights = [], notes = [], format = "epub", names = {} }: { highlights?: Highlight[]; notes?: BookNote[]; format?: BookFormat; names?: ColorNames } = {}) {
  const backend: Backend = { ...sampleBackend(0), ...sampleAnnotations(highlights, notes), ...sampleColorNames(names) };
  const controls = {
    goLeft: vi.fn(),
    goRight: vi.fn(),
    place: vi.fn(() => ({ cfi: "epubcfi(/6/4)", segment: 1, offset: 500, quote: "" })),
    clearSelection: vi.fn(),
    clearMark: vi.fn(),
    focus: vi.fn(),
    nextHighlight: vi.fn(() => ({ kind: "highlight", id: "h1", rect })),
  } as unknown as BookViewControls;
  let props = null as BookViewProps | null;
  const View = (next: BookViewProps) => {
    props = next;
    return null;
  };
  const book = { id: "b1", title: "T", author: null, language: null, format, status: "reading", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null } as const;
  const views = { epub: View, txt: View, pdf: View };
  render(
    <ColorNamesProvider backend={backend}>
      <Reader backend={backend} book={book} language="pt-BR" t={t} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={views} />
    </ColorNamesProvider>,
  );
  const view = () => props as BookViewProps;
  await act(async () => view().onReady([], controls));
  return {
    backend,
    controls,
    view,
    select: (where: HighlightPlace | null = place) => act(async () => view().onSelection({ place: where, text: "coração", rect })),
    unselect: () => act(async () => view().onSelection(null)),
    show: (kind: "highlight" | "note", id: string) => act(async () => view().onAnnotation({ kind, id, rect })),
  };
}

const menu = () => screen.queryByRole("dialog");
const press = (name: string) => act(async () => void fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name })));
const key = (name: string, target: Element = document.body, more = {}) => act(async () => void fireEvent.keyDown(target, { key: name, ...more }));
const write = (text: string) => fireEvent.change(screen.getByRole("textbox", { name: "Nota" }), { target: { value: text } });

describe("menu of a selection", () => {
  it("has nothing to translate where there is no word", async () => {
    const { view } = await open();
    await act(async () => view().onSelection({ place, text: "* * *", rect }));
    expect(within(menu() as HTMLElement).queryByText("Traduzir")).toBeNull();
  });

  it("paints with the color chosen and gives the keyboard back to the book", async () => {
    const { select, view, controls } = await open();
    await select();
    expect(menu()?.getAttribute("aria-label")).toBe("Ações do trecho selecionado");
    expect(within(menu() as HTMLElement).getByText("Traduzir")).toBeTruthy();
    await press("Rosa (4)");
    expect(view().highlights).toEqual([expect.objectContaining({ ...place, color: "pink", note: null })]);
    expect(menu()).toBeNull();
    expect(controls.clearSelection).toHaveBeenCalled();
    expect(controls.focus).toHaveBeenCalled();
  });

  it("paints with the keys 1 to 5 while the focus is in the book", async () => {
    const { select, view } = await open();
    await select();
    await key("5");
    expect(view().highlights[0]?.color).toBe("orange");
    await key("1");
    expect(view().highlights).toHaveLength(1);
  });

  it("goes into the menu with Tab, and Esc closes it", async () => {
    const { select, controls } = await open();
    await select();
    expect(menu()?.contains(document.activeElement)).toBe(false);
    await key("Tab");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(null);
    expect(document.activeElement?.textContent).toBe("Destaque");
    await key("Escape", document.activeElement as Element);
    expect(menu()).toBeNull();
    expect(controls.focus).toHaveBeenCalled();
  });

  it("writes a note with the last color used", async () => {
    const { select, unselect, view } = await open();
    await select();
    await press("Azul (3)");
    await select({ ...place, offset: 90 });
    await key("n");
    // The text field takes the focus, and the book its selection away.
    await unselect();
    write("uma nota 👩‍👧");
    await key("Enter", screen.getByRole("textbox", { name: "Nota" }), { ctrlKey: true });
    expect(view().highlights[1]).toMatchObject({ offset: 90, color: "blue", note: "uma nota 👩‍👧" });
  });

  it("highlights with the last color used, from a bar with no numbers", async () => {
    const { select, view } = await open();
    await select();
    expect(menu()?.textContent).not.toMatch(/[1-5]/);
    await press("Laranja (5)");
    await select({ ...place, offset: 90 });
    expect(within(menu() as HTMLElement).getByRole("button", { name: "Destaque" }).title).toBe("Destaque: Laranja");
    await press("Destaque");
    expect(view().highlights[1]).toMatchObject({ offset: 90, color: "orange" });
  });

  it("calls a color by the name the user gave it", async () => {
    const { select, backend } = await open({ names: { blue: "Definição" } });
    const create = vi.spyOn(backend, "createHighlight");
    await select();
    const swatch = within(menu() as HTMLElement).getByRole("button", { name: "Definição (3)" });
    expect(swatch.title).toBe("Definição (3)");
    expect(within(menu() as HTMLElement).getByRole("button", { name: "Verde (2)" })).toBeTruthy();
    await press("Definição (3)");
    expect(create.mock.calls[0]?.[2]).toBe("blue");
    // The button of the last color says the name too.
    await select();
    expect(within(menu() as HTMLElement).getByRole("button", { name: "Destaque" }).title).toBe("Destaque: Definição");
  });

  it("closes when the selection ends", async () => {
    const { select, unselect } = await open();
    await select();
    await unselect();
    expect(menu()).toBeNull();
  });

  it("copies the text, or says it could not", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const { select } = await open();
    await select();
    await press("Copiar");
    expect(writeText).toHaveBeenCalledWith("coração");
    expect(menu()).toBeNull();
    writeText.mockRejectedValue(new Error("no"));
    await select();
    await press("Copiar");
    expect(screen.getByRole("alert").textContent).toContain("Ctrl+C");
  });

  it("only copies where there cannot be a highlight, and says why", async () => {
    const { select, view } = await open();
    await select(null);
    expect(screen.queryByRole("button", { name: "Amarelo (1)" })).toBeNull();
    expect(menu()?.textContent).toContain("páginas fixas");
    await key("1");
    expect(view().highlights).toEqual([]);
  });

  it.each([
    ["invalid_anchor", "Não dá para destacar este trecho. Selecione um pedaço menor."],
    ["invalid_quote", "Este trecho não tem texto ou é longo demais. Selecione um pedaço menor."],
    ["invalid_color", "Esta cor de destaque não é aceita."],
  ])("explains %s and keeps the menu", async (code, text) => {
    const { select, backend } = await open();
    vi.spyOn(backend, "createHighlight").mockRejectedValue({ code });
    await select();
    await key("1");
    expect(screen.getByRole("alert").textContent).toBe(text);
    expect(menu()).toBeTruthy();
  });
});

describe("menu of a highlight", () => {
  it("shows the color and changes it", async () => {
    const { show, view } = await open({ highlights: [saved] });
    await show("highlight", "h1");
    expect(screen.getByRole("button", { name: "Verde (2)" }).getAttribute("aria-pressed")).toBe("true");
    await press("Amarelo (1)");
    expect(view().highlights[0]?.color).toBe("yellow");
    expect(menu()).toBeTruthy();
  });

  it("shows the note as plain text, edits it and takes it away", async () => {
    const { show, view } = await open({ highlights: [{ ...saved, note: "<img src=x> oi" }] });
    await show("highlight", "h1");
    expect(menu()?.textContent).toContain("<img src=x> oi");
    expect(menu()?.querySelector("img")).toBeNull();
    await press("Editar nota");
    write("outra");
    await press("Salvar");
    expect(view().highlights[0]?.note).toBe("outra");
    await show("highlight", "h1");
    await press("Editar nota");
    write(" ");
    await press("Salvar");
    expect(view().highlights[0]?.note).toBeNull();
  });

  it("deletes at once, but asks first when there is a note", async () => {
    const { show, view } = await open({ highlights: [saved, { ...saved, id: "h2", note: "minha" }] });
    await show("highlight", "h1");
    await press("Apagar destaque");
    await show("highlight", "h2");
    await press("Apagar destaque");
    expect(view().highlights.map(({ id }) => id)).toEqual(["h2"]);
    await press("Apagar");
    expect(view().highlights).toEqual([]);
    expect(menu()).toBeNull();
  });

  it("keeps a note half written when the user clicks outside or it cannot be saved", async () => {
    const { show, backend, select } = await open({ highlights: [saved] });
    vi.spyOn(backend, "setHighlightNote").mockRejectedValue({ code: "note_too_long" });
    await show("highlight", "h1");
    await press("Escrever nota");
    write("pela metade");
    await act(async () => void fireEvent(window, new Event("blur")));
    await select();
    await press("Salvar");
    expect(screen.getByRole("alert").textContent).toContain("10.000");
    expect(screen.getByRole("textbox", { name: "Nota" })).toHaveProperty("value", "pela metade");
  });

  it("closes when the user clicks the book, which is in a frame", async () => {
    const { show, controls } = await open({ highlights: [saved] });
    await show("highlight", "h1");
    await act(async () => void fireEvent(window, new Event("blur")));
    expect(menu()).toBeNull();
    expect(controls.focus).not.toHaveBeenCalled();
  });

  it("closes when the book scrolls under it, but not over a note half written", async () => {
    const { show } = await open({ highlights: [saved] });
    const scroll = () => act(async () => void fireEvent.scroll(document.body));
    await show("highlight", "h1");
    await scroll();
    expect(menu()).toBeNull();
    await show("highlight", "h1");
    await press("Escrever nota");
    write("pela metade");
    await scroll();
    expect(screen.getByRole("textbox", { name: "Nota" })).toHaveProperty("value", "pela metade");
  });

  it("opens with Ctrl+H, without the mouse", async () => {
    const { controls } = await open({ highlights: [saved] });
    await key("h", document.body, { ctrlKey: true });
    expect(menu()?.getAttribute("aria-label")).toBe("Destaque");
    await key("h", document.body, { ctrlKey: true });
    expect(controls.nextHighlight).toHaveBeenLastCalledWith("h1");
  });
});

describe("loose notes", () => {
  it("writes one at the place on screen, with the button or Ctrl+M", async () => {
    const { view } = await open();
    await chooseTool("Nota nesta posição");
    expect(screen.getByRole("button", { name: "Salvar" })).toHaveProperty("disabled", true);
    write("aqui");
    await press("Salvar");
    expect(view().notes).toEqual([expect.objectContaining({ segment: 1, offset: 500, anchor: { cfi: "epubcfi(/6/4)" }, body: "aqui" })]);
    await key("m", document.body, { ctrlKey: true });
    expect(screen.getByRole("textbox", { name: "Nota" })).toBeTruthy();
  });

  it("shows, edits and deletes one", async () => {
    const { show, view } = await open({ notes: [note] });
    await show("note", "n1");
    expect(menu()?.textContent).toContain("solta <b>x</b>");
    await press("Editar nota");
    write("nova");
    await press("Salvar");
    expect(view().notes[0]?.body).toBe("nova");
    await show("note", "n1");
    await press("Apagar nota");
    await press("Apagar");
    expect(view().notes).toEqual([]);
  });
});

describe("what the AI writes while the book is open", () => {
  const byAi: BookNote = { ...note, id: "n2", body: "da IA", source: "ai" };

  function listening(overrides: Partial<Backend> = {}) {
    const highlights: Highlight[] = [];
    const notes: BookNote[] = [note];
    let tell = (_bookId: string) => {};
    const unsubscribe = vi.fn();
    const store = sampleAnnotations(highlights, notes);
    const subscribeAnnotations = async (listener: (bookId: string) => void) => {
      tell = listener;
      return unsubscribe;
    };
    const backend: Backend = { ...sampleBackend(0), ...store, subscribeAnnotations, ...overrides };
    const onError = vi.fn();
    const hook = renderHook(() => useAnnotations(backend, "b1", onError));
    return { ...hook, highlights, notes, store, unsubscribe, onError, tell: (bookId: string) => act(async () => tell(bookId)) };
  }

  it("shows at once, and an edit too", async () => {
    const { result, notes, highlights, tell } = listening();
    await act(async () => {});
    notes[0] = { ...note, body: "editada" };
    notes.push(byAi);
    highlights.push({ ...saved, source: "ai" });
    expect(result.current.notes).toEqual([note]);
    await tell("b1");
    expect(result.current.notes.map(({ body }) => body)).toEqual(["editada", "da IA"]);
    expect(result.current.highlights).toEqual([{ ...saved, source: "ai" }]);
  });

  it("does not list again for another book", async () => {
    const { result, notes, tell } = listening();
    await act(async () => {});
    notes.push(byAi);
    await tell("b2");
    expect(result.current.notes).toEqual([note]);
  });

  it("does not lose what the user saved while an older list was on its way", async () => {
    const lists: ((notes: BookNote[]) => void)[] = [];
    const listNotes = vi.fn(() => new Promise<BookNote[]>((resolve) => lists.push(resolve)));
    const { result, tell } = listening({ listNotes });
    await act(async () => lists.shift()?.([note]));
    await tell("b1");
    await act(async () => void (await result.current.addNote({ segment: 1, offset: 0, anchor: { cfi: "epubcfi(/6/4)" } }, "minha")));
    const mine = result.current.notes[1] as BookNote;
    expect(mine.body).toBe("minha");
    // The old list, without it, is not shown: it is asked for again.
    await act(async () => lists.shift()?.([note, byAi]));
    expect(result.current.notes).toEqual([note, mine]);
    await act(async () => lists.shift()?.([note, byAi, mine]));
    expect(result.current.notes).toEqual([note, byAi, mine]);
  });

  it("does not show twice a note that a list brought before its own answer", async () => {
    let answer = (_added: BookNote) => {};
    const createNote = () => new Promise<BookNote>((resolve) => (answer = resolve));
    const { result, notes, tell } = listening({ createNote });
    await act(async () => {});
    const mine: BookNote = { ...note, id: "n3", body: "minha" };
    const adding = result.current.addNote({ segment: 1, offset: 0, anchor: { cfi: "epubcfi(/6/4)" } }, "minha");
    notes.push(mine);
    await tell("b1");
    await act(async () => {
      answer(mine);
      await adding;
    });
    expect(result.current.notes).toEqual([note, mine]);
  });

  it("stops listening when the book closes, and is quiet if it never could", async () => {
    const { unmount, unsubscribe } = listening();
    await act(async () => unmount());
    expect(unsubscribe).toHaveBeenCalledOnce();
    const failing = listening({ subscribeAnnotations: () => Promise.reject(new Error("no")) });
    await act(async () => {});
    expect(failing.result.current.notes).toEqual([note]);
    expect(failing.onError).not.toHaveBeenCalled();
  });
});

describe("a text that changed place", () => {
  it("saves the new place", async () => {
    const { view } = await open({ highlights: [{ ...saved, orphan: true, note: "fica" }] });
    await act(async () => view().onHighlightMoved("h1", { ...place, offset: 77 }));
    expect(view().highlights[0]).toMatchObject({ offset: 77, orphan: false, note: "fica" });
  });

  it("keeps the highlight and its note when the text is gone, and says so", async () => {
    const { view } = await open({ highlights: [{ ...saved, note: "fica" }] });
    await act(async () => view().onHighlightLost("h1"));
    expect(view().highlights[0]).toMatchObject({ orphan: true, note: "fica", quote: "coração" });
    expect(screen.getByText(/não foi encontrado no texto/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.queryByText(/não foi encontrado no texto/)).toBeNull();
  });
});

describe("citing a selection", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute("open", "");
    };
  });

  it("has its button next to the others, and opens the window in place of the menu", async () => {
    const { select, backend } = await open();
    const draft = { citation: { authors: [], title: "T", subtitle: "", edition: null, place: "", publisher: "", year: null, firstSheet: null }, saved: false, locator: { kind: "none" as const }, sheet: false };
    vi.spyOn(backend, "getCitation").mockResolvedValue(draft);
    await select();
    const names = within(menu() as HTMLElement).getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent);
    expect(names).toEqual(expect.arrayContaining(["Destaque", "Escrever nota", "Copiar", "Copiar citação"]));
    await press("Copiar citação");
    expect(screen.getByRole("dialog", { name: "Citação" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Ações do trecho selecionado" })).toBeNull();
  });
});

describe("a citation that cannot start", () => {
  it("says why, and not the general error", async () => {
    const { select, backend } = await open();
    vi.spyOn(backend, "getCitation").mockRejectedValue({ code: "invalid_citation" });
    await select();
    await press("Copiar citação");
    expect(screen.getByRole("alert").textContent).toContain(t.errorInvalidCitation);
  });
});
