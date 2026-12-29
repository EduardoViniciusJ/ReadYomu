import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { NoteForm } from "../reader/annotations/NoteForm";
import type { Backend, BookLinkTarget, BookNote, BookSummary, Highlight } from "../contracts";
import { sampleAnnotations } from "../dev/sampleAnnotations";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../dev/sampleBackend";
import { messages } from "../i18n";
import { highlight } from "../reader/highlightNav/testHighlight";
import { Reader } from "../reader/Reader";
import type { BookViewControls, BookViewProps } from "../reader/types";

const book: BookSummary = { id: "b1", title: "O Farol", author: null, language: "pt-BR", format: "pdf", status: "unread", progress: 0, lastOpenedAt: null, importedAt: 0, pageCount: null };
const other: BookSummary = { ...book, id: "b2", title: "Atlas" };

beforeEach(() => {
  // jsdom has no modal dialogs; a browser tells `close` when one closes.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A backend where links arrive one at a time, as Rust hands them over. */
function linked(waiting: BookLinkTarget | { code: string } | null) {
  let listener = () => {};
  let slot = waiting;
  const backend: Backend = {
    ...sampleBackend(0),
    takeBookLink: vi.fn(async () => {
      const found = slot;
      slot = null;
      if (found && "code" in found) throw found;
      return found;
    }),
    subscribeBookLinks: vi.fn(async (next: () => void) => {
      listener = next;
      return () => {};
    }),
    openBook: vi.fn(async (id: string) => (id === book.id ? book : other)),
    closeBook: vi.fn(async () => {}),
    readBookRange: vi.fn(async () => ({ size: 0, bytes: new Uint8Array() })),
  };
  const arrive = (next: BookLinkTarget | { code: string }) =>
    act(async () => {
      slot = next;
      listener();
    });
  return { backend, arrive };
}

const heading = (name: string) => screen.findByRole("heading", { level: 1, name });

describe("a link of an exported note", () => {
  it("opens the book when the app was closed", async () => {
    const { backend } = linked({ bookId: "b1", note: "n1" });
    render(<App backend={backend} />);
    expect(await heading("O Farol")).toBeTruthy();
    expect(backend.openBook).toHaveBeenCalledExactlyOnceWith("b1");
  });

  it("changes the book that is open", async () => {
    const { backend, arrive } = linked(null);
    render(<App backend={backend} startBook={book} />);
    expect(await heading("O Farol")).toBeTruthy();
    await arrive({ bookId: "b2", note: "n1" });
    expect(await heading("Atlas")).toBeTruthy();
  });

  it("does not open again the book that is already open", async () => {
    const { backend, arrive } = linked(null);
    render(<App backend={backend} startBook={book} />);
    await heading("O Farol");
    await arrive({ bookId: "b1", note: "n1" });
    expect(backend.openBook).not.toHaveBeenCalled();
  });

  it.each([
    ["book_link_invalid", "Este link do ReadYomu não é válido."],
    ["book_link_book_missing", "O livro deste link não está na biblioteca."],
    ["book_link_item_missing", "O destaque ou a nota deste link foi apagado."],
  ])("only warns for %s", async (code, warning) => {
    const { backend } = linked({ code });
    render(<App backend={backend} />);
    expect((await screen.findByRole("alert")).textContent).toContain(warning);
    expect(await heading("Todos os livros")).toBeTruthy();
    expect(backend.openBook).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

/** The warning of the link; the reader of these books also warns that it has no file. */
const warning = () => screen.getByText(/nota sem salvar/).closest<HTMLElement>("[role=alert]") as HTMLElement;

const third: BookSummary = { ...book, id: "b3", title: "Terceiro" };
const t = messages("pt-BR");

/** A promise the test answers when it wants. */
function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe("a link while a note is not saved", () => {
  async function writing(typed: string | null) {
    const { backend, arrive } = linked(null);
    render(
      <>
        <NoteForm text="" canBeEmpty={false} onChanged={() => {}} onSave={async () => {}} onCancel={() => {}} t={t} />
        <App backend={backend} startBook={book} />
      </>,
    );
    await heading("O Farol");
    if (typed !== null) fireEvent.change(screen.getByRole("textbox", { name: "Nota" }), { target: { value: typed } });
    await arrive({ bookId: "b2", note: "n1" });
    return { backend };
  }

  it("is held, and opens only if the user says so", async () => {
    const { backend } = await writing("meia frase");
    expect(backend.openBook).not.toHaveBeenCalled();
    expect(warning()).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Abrir assim mesmo" })));
    expect(await heading("Atlas")).toBeTruthy();
    expect(screen.queryByText(/nota sem salvar/)).toBeNull();
  });

  it("is dropped on cancel, and the note stays", async () => {
    const { backend } = await writing("meia frase");
    fireEvent.click(within(warning()).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText(/nota sem salvar/)).toBeNull();
    expect(backend.openBook).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("meia frase")).toBeTruthy();
  });

  it("opens straight away when nothing was typed", async () => {
    await writing(null);
    expect(await heading("Atlas")).toBeTruthy();
  });
});

describe("links one after the other", () => {
  async function onTheFirstBook() {
    const { backend, arrive } = linked(null);
    const opening: (() => void)[] = [];
    const books = { b1: book, b2: other, b3: third };
    backend.openBook = vi.fn((id: string) => {
      const wait = later<BookSummary>();
      opening.push(() => wait.resolve(books[id as keyof typeof books]));
      return wait.promise;
    });
    render(<App backend={backend} startBook={book} />);
    await heading("O Farol");
    const asked = () => vi.mocked(backend.openBook).mock.calls.map(([id]) => id);
    const answer = () => act(async () => opening.shift()?.());
    return { backend, arrive, asked, answer };
  }

  it("open one at a time, and give Rust back the book on the screen", async () => {
    const { arrive, asked, answer } = await onTheFirstBook();
    await arrive({ bookId: "b2", note: "n1" });
    await arrive({ bookId: "b3", note: "n1" });
    expect(asked()).toEqual(["b2"]);
    await answer();
    expect(asked()).toEqual(["b2", "b1"]);
    await answer();
    await answer();
    expect(asked()).toEqual(["b2", "b1", "b3"]);
    expect(await heading("Terceiro")).toBeTruthy();
  });

  it("give Rust back the book on the screen when the newer link is for it", async () => {
    const { arrive, asked, answer } = await onTheFirstBook();
    await arrive({ bookId: "b2", note: "n1" });
    await arrive({ bookId: "b1", note: "n1" });
    await answer();
    await answer();
    expect(asked()).toEqual(["b2", "b1"]);
    expect(await heading("O Farol")).toBeTruthy();
  });

  /** The first answer of Rust comes after the second. */
  async function outOfOrder() {
    const { backend, arrive, asked, answer } = await onTheFirstBook();
    const slow = later<BookLinkTarget | null>();
    vi.mocked(backend.takeBookLink).mockImplementationOnce(() => slow.promise);
    await arrive({ bookId: "b2", note: "n1" });
    return { arrive, asked, answer, slow };
  }

  it("an older answer does not undo a newer one", async () => {
    const { arrive, asked, answer, slow } = await outOfOrder();
    await arrive({ bookId: "b3", note: "n1" });
    await answer();
    await act(async () => slow.resolve({ bookId: "b2", note: "n1" }));
    expect(asked()).toEqual(["b3"]);
    expect(await heading("Terceiro")).toBeTruthy();
  });

  it("an older failure does not warn over a newer link", async () => {
    const { arrive, answer, slow } = await outOfOrder();
    await arrive({ bookId: "b3", note: "n1" });
    await answer();
    await act(async () => slow.reject({ code: "book_link_invalid" }));
    expect(screen.queryByText("Este link do ReadYomu não é válido.")).toBeNull();
  });

  it("an empty answer does not cancel a real one", async () => {
    const { backend, arrive, answer } = await onTheFirstBook();
    const slow = later<BookLinkTarget | null>();
    vi.mocked(backend.takeBookLink).mockImplementationOnce(() => slow.promise).mockImplementationOnce(async () => null);
    await arrive({ bookId: "b2", note: "n1" });
    await arrive({ bookId: "b2", note: "n1" });
    await act(async () => slow.resolve({ bookId: "b2", note: "n1" }));
    await answer();
    expect(await heading("Atlas")).toBeTruthy();
  });
});

describe("a link over an open dialog", () => {
  it.each([
    ["k", "the palette"],
    ["/", "the shortcuts"],
  ])("closes what Ctrl+%s opened (%s)", async (key) => {
    const { backend, arrive } = linked(null);
    render(<App backend={backend} />);
    await heading("Todos os livros");
    await act(async () => void fireEvent.keyDown(document.body, { key, ctrlKey: true }));
    expect(document.querySelector("dialog[open]")).toBeTruthy();
    await arrive({ code: "book_link_item_missing" });
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});

const mark = highlight("h1", { segment: 2, offset: 5 });
const lost = highlight("h2", { segment: 3, offset: 0, orphan: true });
const note: BookNote = { id: "n1", segment: 4, offset: 0, anchor: { cfi: "epubcfi(n1)" }, body: "n", source: "user", chapter: null, page: null, createdAt: 0, updatedAt: 0 };
const whole: BookNote = { ...note, id: "n2", segment: null, offset: null, anchor: null };

/** The reader with a view that only records where it was sent. */
async function reader(target: BookLinkTarget, highlights: Highlight[] = [mark, lost], more: Partial<Backend> = {}) {
  const backend: Backend = { ...sampleBackend(0), ...sampleAnnotations(highlights, [note, whole]), ...more };
  const controls = {
    goLeft: vi.fn(),
    goRight: vi.fn(),
    goToPlace: vi.fn(),
    place: vi.fn(() => ({ segment: 0, offset: 0, cfi: "", quote: "" })),
    clearSelection: vi.fn(),
    clearMark: vi.fn(),
    focus: vi.fn(),
    nextHighlight: vi.fn(() => null),
    showHighlight: vi.fn(),
    progressOf: vi.fn(async (places: unknown[]) => places.map(() => 0)),
  };
  let props = null as BookViewProps | null;
  const View = (next: BookViewProps) => {
    props = next;
    return null;
  };
  const onLinked = vi.fn();
  const screenOf = (linkedTo: BookLinkTarget | null) => (
    <Reader backend={backend} book={{ ...book, format: "epub" }} language="pt-BR" t={messages("pt-BR")} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={{ epub: View, txt: View, pdf: View }} linked={linkedTo} onLinked={onLinked} />
  );
  const { rerender } = render(screenOf(target));
  const open = () => act(async () => (props as BookViewProps).onReady([], controls as unknown as BookViewControls));
  const moveByHand = () => act(async () => (props as BookViewProps).onMoved?.());
  return { controls, onLinked, open, moveByHand, send: (next: BookLinkTarget | null) => act(async () => rerender(screenOf(next))) };
}

describe("the reader", () => {
  it("jumps to the highlight once, after the book is open", async () => {
    const { controls, onLinked, open } = await reader({ bookId: "b1", highlight: "h1" });
    expect(controls.showHighlight).not.toHaveBeenCalled();
    await open();
    expect(controls.showHighlight).toHaveBeenCalledExactlyOnceWith(mark);
    expect(onLinked).toHaveBeenCalledOnce();
  });

  it("goes to the saved place of a lost highlight and of a note", async () => {
    const { controls, open, send } = await reader({ bookId: "b1", highlight: "h2" });
    await open();
    expect(controls.goToPlace).toHaveBeenLastCalledWith({ segment: 3, offset: 0, cfi: lost.anchor && "cfi" in lost.anchor ? lost.anchor.cfi : "" });
    await send({ bookId: "b1", note: "n1" });
    expect(controls.goToPlace).toHaveBeenLastCalledWith({ segment: 4, offset: 0, cfi: "epubcfi(n1)" });
    expect(controls.showHighlight).not.toHaveBeenCalled();
  });

  /** The list of notes answers when the test wants; a change makes it be asked again. */
  async function slowNotes() {
    const first = later<BookNote[]>();
    let change: (bookId: string) => void = () => {};
    const listNotes = vi.fn().mockImplementationOnce(() => first.promise).mockImplementation(async () => [note]);
    const subscribeAnnotations = async (listener: (bookId: string) => void) => {
      change = listener;
      return () => {};
    };
    const view = await reader({ bookId: "b1", note: "n1" }, [], { listNotes, subscribeAnnotations });
    await view.open();
    const reload = () => act(async () => change("b1"));
    return { ...view, first, reload };
  }

  it.each([
    ["fails", (first: ReturnType<typeof later<BookNote[]>>) => first.reject({ code: "database_error" })],
    ["comes without it", (first: ReturnType<typeof later<BookNote[]>>) => first.resolve([])],
  ])("gives up when the list %s", async (_, answer) => {
    const { controls, onLinked, first, reload } = await slowNotes();
    await act(async () => answer(first));
    expect(onLinked).toHaveBeenCalled();
    await reload();
    expect(controls.goToPlace).not.toHaveBeenCalled();
  });

  it("gives up when the user moves in the book first", async () => {
    const { onLinked, moveByHand } = await slowNotes();
    await moveByHand();
    expect(onLinked).toHaveBeenCalled();
  });

  it("stays where it opened for a note of the whole book", async () => {
    const { controls, onLinked, open } = await reader({ bookId: "b1", note: "n2" });
    await open();
    expect(controls.goToPlace).not.toHaveBeenCalled();
    expect(onLinked).toHaveBeenCalledOnce();
  });
});
