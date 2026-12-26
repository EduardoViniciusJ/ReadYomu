import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookSummary, UiLanguage } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";
import { messages } from "../i18n";
import { Library } from "./Library";
import type { LibrarySearch } from "./search/useLibrarySearch";

// jsdom has no layout: pretend the shelf is a 800 x 600 box.
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const book = (title: string, fields: Partial<BookSummary> = {}): BookSummary => ({
  id: title,
  title,
  author: "Nell Ashgrove",
  language: "en",
  format: "epub",
  status: "unread",
  progress: 0,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
  ...fields,
});

const three = [
  book("Farol"),
  book("Memória", { status: "reading", progress: 0.25, lastOpenedAt: 1_700_000_000_000, format: "pdf" }),
  book("Zinco", { status: "finished", progress: 1, lastOpenedAt: 1_600_000_000_000, language: null, author: null }),
];

const noSearch: LibrarySearch = {
  open: false,
  setOpen: () => {},
  query: "",
  setQuery: () => {},
  found: null,
  loading: false,
  error: null,
  search: () => {},
  more: () => {},
  moreIn: async () => {},
  forget: () => {},
};
const noImports = { files: [], error: null, version: 0, start: () => {}, clear: () => {} };

async function show(listBooks: () => Promise<BookSummary[]>, language: UiLanguage = "pt-BR") {
  const backend = { ...sampleBackend(0), listBooks };
  const t = messages(language);
  await act(async () => {
    render(<Library backend={backend} imports={noImports} language={language} t={t} error={null} goal={null} onGoal={() => {}} settings={null} settingsPage={() => null} search={noSearch} onRead={() => {}} />);
  });
}

const shelf = () => screen.getByRole("region", { name: /Livros|Books/ });
const items = () => within(shelf()).getAllByRole("listitem");
const titles = () => items().map((item) => three.find(({ title }) => within(item).queryByTitle(title))?.title);
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value } });
const search = (value: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value } });

describe("sidebar", () => {
  it("counts each shelf and shows the chosen one", async () => {
    await show(async () => three);
    const nav = screen.getByRole("navigation");
    expect(within(nav).getByRole("button", { name: /Todos 3/ }).getAttribute("aria-current")).toBe("true");
    fireEvent.click(within(nav).getByRole("button", { name: /Terminados 1/ }));
    expect(titles()).toEqual(["Zinco"]);
    expect(screen.getByRole("heading", { level: 1, name: "Terminados" })).toBeTruthy();
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Estado" }).value).toBe("finished");
  });

  it("offers the book in progress", async () => {
    await show(async () => three);
    const card = screen.getByRole("region", { name: "Continuar lendo" });
    expect(within(card).getByText("Memória")).toBeTruthy();
    expect(within(card).getByText(/25\s?%/)).toBeTruthy();
    // Only once: not in the sidebar anymore.
    expect(within(screen.getByRole("complementary")).queryByText("Memória")).toBeNull();
  });

  it("keeps the book in progress out of the way of a search, a filter and a shelf", async () => {
    await show(async () => three);
    const card = () => screen.queryByRole("region", { name: "Continuar lendo" });
    search("farol");
    expect(card()).toBeNull();
    search("");
    expect(card()).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Estado" }), { target: { value: "finished" } });
    expect(card()).toBeNull();
  });

  it("offers nothing to continue when no book is in progress", async () => {
    await show(async () => three.filter(({ status }) => status !== "reading"));
    expect(screen.queryByRole("region", { name: "Continuar lendo" })).toBeNull();
  });

  it("keeps what does not exist yet disabled", async () => {
    await show(async () => three);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Vocabulário" }).disabled).toBe(true);
  });
});

describe("books", () => {
  it("searches by title or author", async () => {
    await show(async () => three);
    search("memoria");
    expect(titles()).toEqual(["Memória"]);
    search("ashgrove");
    expect(titles()).toEqual(["Memória", "Farol"]);
  });

  it("filters and sorts", async () => {
    await show(async () => three);
    expect(titles()).toEqual(["Memória", "Zinco", "Farol"]);
    choose("Ordenar por", "title");
    expect(titles()).toEqual(["Farol", "Memória", "Zinco"]);
    choose("Idioma do livro", "en");
    expect(titles()).toEqual(["Farol", "Memória"]);
    choose("Formato", "pdf");
    expect(titles()).toEqual(["Memória"]);
    expect(screen.getByRole("status").textContent).toBe("1 livro");
  });

  it("switches between grid and list", async () => {
    await show(async () => three);
    const list = screen.getByRole("button", { name: "Lista" });
    expect(screen.queryByText("Nunca aberto")).toBeNull();
    fireEvent.click(list);
    expect(list.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Nunca aberto")).toBeTruthy();
    expect(screen.queryByRole("combobox", { name: "Tamanho da capa" })).toBeNull();
  });

  it("fits more covers per row when they are small", async () => {
    await show(sampleBackend(1000).listBooks);
    const columns = () => shelf().querySelector<HTMLElement>(".grid")?.style.gridTemplateColumns;
    expect(columns()).toBe("repeat(4, 170px)");
    choose("Tamanho da capa", "small");
    expect(columns()).toBe("repeat(5, 131px)");
    choose("Tamanho da capa", "large");
    expect(columns()).toBe("repeat(3, 234px)");
  });

  it("centers the covers, with no empty column at the end when the books are few", async () => {
    await show(async () => three);
    const grid = () => shelf().querySelector<HTMLElement>(".grid");
    // 752 pixels take 5 small covers; 3 are drawn, and the space left goes to both sides.
    choose("Tamanho da capa", "small");
    expect(grid()?.style.gridTemplateColumns).toBe("repeat(3, 131px)");
    expect(grid()?.classList.contains("justify-center-safe")).toBe(true);
  });

  it("draws only what is on screen but tells how many there are", async () => {
    await show(sampleBackend(1000).listBooks, "en");
    expect(screen.getByRole("status").textContent).toBe("1,000 books");
    expect(items().length).toBeLessThan(60);
    expect(items()[0]?.getAttribute("aria-setsize")).toBe("1000");
  });
});

describe("shelf size", () => {
  // Wider covers are also taller. If the scroll bar takes width only when it shows,
  // then at some heights the covers fit with it and do not fit without it: the bar
  // comes and goes forever, and React ends up taking the whole screen down.
  it("settles at any window height", async () => {
    const SCROLL_BAR = 15;
    const PADDING = 48;
    const observers = new Set<ResizeObserverCallback>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly callback: ResizeObserverCallback) {}
        observe() {
          observers.add(this.callback);
        }
        unobserve() {}
        disconnect() {
          observers.delete(this.callback);
        }
      },
    );
    let boxHeight = 0;
    const hasScrollBar = (box: Element) => {
      const list = box.querySelector<HTMLElement>("[role=list]");
      const overflows = Number.parseFloat(list?.style.height ?? "0") + PADDING > boxHeight;
      return box.classList.contains("overflow-y-scroll") || overflows;
    };
    const innerWidth = vi.spyOn(HTMLElement.prototype, "clientWidth", "get");
    innerWidth.mockImplementation(function (this: HTMLElement) {
      return hasScrollBar(this) ? 1040 - SCROLL_BAR : 1040;
    });
    const layout = () => act(async () => observers.forEach((notify) => notify([], {} as ResizeObserver)));

    await show(sampleBackend(4).listBooks);
    const unsettled: number[] = [];
    for (boxHeight = 400; boxHeight <= 500; boxHeight += 2) {
      for (let pass = 0; pass < 4; pass++) await layout();
      const settled = shelf().clientWidth;
      await layout();
      if (shelf().clientWidth !== settled) unsettled.push(boxHeight);
    }
    expect(unsettled).toEqual([]);
  });
});

describe("without books to show", () => {
  it("explains an empty library", async () => {
    await show(async () => []);
    expect(screen.getByText("Sua biblioteca está vazia")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("clears a search that found nothing", async () => {
    await show(async () => three);
    search("xyz");
    expect(screen.getByText("Nenhum livro encontrado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Limpar busca e filtros" }));
    expect(items()).toHaveLength(3);
  });

  it("says it is loading", async () => {
    await show(() => new Promise(() => {}));
    expect(screen.getByText("Carregando os livros…")).toBeTruthy();
    expect(screen.queryByText("Sua biblioteca está vazia")).toBeNull();
  });

  it("shows a friendly error, not an empty library", async () => {
    await show(() => Promise.reject(new Error("disk")));
    expect(screen.getByRole("alert").textContent).toBe("Algo deu errado. Tente de novo.");
    expect(screen.queryByText("Sua biblioteca está vazia")).toBeNull();
  });
});
