import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../../App";
import type { Backend, BookHits, BookSummary, LibraryPage, SearchHit } from "../../contracts";
import { sampleBackend } from "../../dev/sampleBackend";
import type { BookViewControls, BookViewProps } from "../../reader/types";

const show = vi.hoisted(() => vi.fn());
const clearMark = vi.hoisted(() => vi.fn());
vi.mock("../../reader/views", () => {
  function View({ onReady }: BookViewProps) {
    useEffect(() => onReady([], { show, clearMark, place: () => null } as Partial<BookViewControls> as BookViewControls), [onReady]);
    return null;
  }
  return { BOOK_VIEWS: { epub: View, txt: View, pdf: View } };
});

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  show.mockClear();
  clearMark.mockClear();
});

const book = (id: string, fields: Partial<BookSummary> = {}): BookSummary => ({
  id,
  title: id,
  author: null,
  language: null,
  format: "epub",
  status: "unread",
  progress: 0,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
  ...fields,
});
const hit = (match: string, segment = 0, before = ""): SearchHit => ({ locator: { segment, offset: 0 }, snippet: { before, match, after: "" } });
const found = (id: string, hits = [hit("sol")], fields: Partial<BookHits> = {}): BookHits => ({ book: book(id), hits, nextCursor: null, ...fields });
const page = (books: BookHits[], nextCursor: string | null = null): LibraryPage => ({ books, nextCursor });

async function start(searchLibrary: Backend["searchLibrary"], more: Partial<Backend> = {}) {
  const backend: Backend = { ...sampleBackend(0), openBook: async (id) => book(id), searchLibrary, ...more };
  await act(async () => void render(<App backend={backend} />));
}

const field = () => screen.getByRole<HTMLInputElement>("searchbox");
const type = (query: string) => fireEvent.change(field(), { target: { value: query } });
const enter = () => act(async () => void fireEvent.submit(screen.getByRole("search")));
async function search(query: string) {
  type(query);
  await enter();
}
const inside = () => screen.queryByRole("region", { name: "Dentro dos livros" });

const hitsOf = (title: string) => within(screen.getByRole("list", { name: title })).getAllByRole("button");

it("groups the results by book and marks the text", async () => {
  await start(async () => page([found("Farol", [hit("Sol", 0, "o ")]), { ...found("Mapa", [hit("sol", 6)]), book: book("Mapa", { format: "pdf" }) }]));
  await search("sol");
  expect(hitsOf("Farol").map((item) => item.textContent)).toEqual(["o Sol"]);
  expect(hitsOf("Farol")[0]?.querySelector("mark")?.textContent).toBe("Sol");
  expect(hitsOf("Mapa")[0]?.textContent).toContain("Página 7");
});

it("opens the book at the result, and the results are still there on the way back", async () => {
  const hits = [hit("sol", 2), hit("sol", 2, "outro ")];
  await start(async () => page([found("Farol", hits)]));
  await search("sol");
  await act(async () => void fireEvent.click(hitsOf("Farol")[1] as HTMLElement));
  expect(show).toHaveBeenCalledExactlyOnceWith(hits[1], 1);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(clearMark).toHaveBeenCalledOnce();

  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Biblioteca" })));
  expect(hitsOf("Farol")).toHaveLength(2);
  expect(field().value).toBe("sol");
});

it("goes on by itself while the answers have few books", async () => {
  const answers = [page([], "a"), page([found("Farol")], "b"), page([found("Zinco")])];
  const searchLibrary = vi.fn<Backend["searchLibrary"]>(async () => answers.shift() ?? page([]));
  await start(searchLibrary);
  await search("sol");
  expect(searchLibrary.mock.calls).toEqual([["sol", null], ["sol", "a"], ["sol", "b"]]);
  expect(hitsOf("Farol")).toHaveLength(1);
  expect(hitsOf("Zinco")).toHaveLength(1);
});

it("stops at a screenful of books and goes on when asked", async () => {
  const many = Array.from({ length: 20 }, (_, n) => found(`Livro ${n}`));
  const answers = [page(many, "x"), page([found("Zinco")])];
  await start(async () => answers.shift() ?? page([]));
  await search("sol");
  expect(screen.queryByRole("list", { name: "Zinco" })).toBeNull();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Mais livros" })));
  expect(hitsOf("Zinco")).toHaveLength(1);
  expect(hitsOf("Livro 0")).toHaveLength(1);
});

it("shows more of one book", async () => {
  const searchBook = vi.fn<Backend["searchBook"]>(async () => ({ hits: [hit("sol", 9)], nextCursor: null }));
  await start(async () => page([found("Farol", [hit("sol")], { nextCursor: "3.1" })]), { searchBook });
  await search("sol");
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Mais neste livro" })));
  expect(searchBook).toHaveBeenCalledWith("Farol", "sol", "3.1");
  expect(hitsOf("Farol")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Mais neste livro" })).toBeNull();
});

it("drops the answer to an old query", async () => {
  let answerOld = (_: LibraryPage) => {};
  const old = new Promise<LibraryPage>((resolve) => (answerOld = resolve));
  await start((query) => (query === "sol" ? old : Promise.resolve(page([found("Zinco")]))));
  await search("sol");
  await search("lua");
  await act(async () => answerOld(page([found("Farol")])));
  expect(screen.queryByRole("list", { name: "Farol" })).toBeNull();
  expect(hitsOf("Zinco")).toHaveLength(1);
});

it("tells when nothing was found and when the search was refused", async () => {
  await start(async (query) => {
    if (query === "longa") throw { code: "search_query_too_long" };
    return page([]);
  });
  await search("nada");
  expect(screen.getByText("Nada encontrado nos seus livros.")).toBeTruthy();
  await search("longa");
  expect(screen.getByRole("alert").textContent).toBe("Esta busca é longa demais.");
});

it("filters the titles at each letter and looks inside the books only when asked", async () => {
  // jsdom has no layout: pretend the shelf is a 800 x 600 box.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  const searchLibrary = vi.fn<Backend["searchLibrary"]>(async () => page([found("Mapa")]));
  await start(searchLibrary, { listBooks: async () => [book("Farol"), book("O sol")] });
  type("sol");
  const shelf = () => within(screen.getByRole("region", { name: "Livros" })).queryAllByRole("button", { name: /^(Farol|O sol)$/ }).map(({ textContent }) => textContent);
  expect(shelf()).toEqual(["O sol"]);
  expect(searchLibrary).not.toHaveBeenCalled();
  expect(inside()).toBeNull();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Buscar “sol” dentro dos livros" })));
  // The titles stay, and the passages come after them.
  expect(shelf()).toEqual(["O sol"]);
  expect(hitsOf("Mapa")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: /dentro dos livros$/ })).toBeNull();
});

it("takes the results away while the text is another one", async () => {
  const searchLibrary = vi.fn<Backend["searchLibrary"]>(async () => page([found("Farol")]));
  await start(searchLibrary);
  await search("sol");
  expect(inside()).toBeTruthy();
  type("sola");
  expect(inside()).toBeNull();
  type("");
  await enter();
  expect(searchLibrary).toHaveBeenCalledOnce();
  expect(inside()).toBeNull();
});

it.each([false, true])("goes to the field from another page with Ctrl+F (with Shift: %s), and Ctrl+, leaves", async (shiftKey) => {
  await start(async () => page([]));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Estatísticas" })));
  expect(screen.queryByRole("searchbox")).toBeNull();
  fireEvent.keyDown(window, { key: "f", ctrlKey: true, shiftKey });
  expect(document.activeElement).toBe(field());
  fireEvent.keyDown(window, { key: ",", ctrlKey: true });
  // The settings have a search of their own.
  expect(screen.getByRole("searchbox").getAttribute("aria-label")).toBe("Buscar nas configurações");
});
