import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary, UiLanguage } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";
import { messages } from "../i18n";
import { Library } from "./Library";
import { useLibrarySearch } from "./search/useLibrarySearch";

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

const noImports = { files: [], error: null, version: 0, start: () => {}, clear: () => {} };

/** The search lives above the library. */
function Shown({ backend, language }: { backend: Backend; language: UiLanguage }) {
  const search = useLibrarySearch(backend);
  return <Library backend={backend} imports={noImports} language={language} t={messages(language)} error={null} goal={null} onGoal={() => {}} settingsPage={() => null} search={search} onRead={() => {}} />;
}

async function show(listBooks: () => Promise<BookSummary[]>, language: UiLanguage = "pt-BR", overrides: Partial<Backend> = {}) {
  const backend = { ...sampleBackend(0), listBooks, ...overrides };
  await act(async () => {
    render(<Shown backend={backend} language={language} />);
  });
}

const shelf = () => screen.getByRole("region", { name: /Livros|Books/ });
const items = () => within(shelf()).getAllByRole("listitem");
const titles = () => items().map((item) => three.find(({ title }) => within(item).queryByTitle(title))?.title);
const order = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** Chooses in the menu of the screen. */
const openOptions = () => fireEvent.keyDown(screen.getByRole("button", { name: /Ordem, filtros/ }), { key: "Enter" });
const choose = (label: string, value: string) => {
  openOptions();
  fireEvent.keyDown(screen.getByRole("menuitem", { name: label }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemradio", { name: value }));
};
const search = (value: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value } });

describe("sidebar", () => {
  it("counts each shelf and shows the chosen one", async () => {
    await show(async () => three);
    const nav = screen.getByRole("navigation");
    expect(within(nav).getByRole("button", { name: /Todos os livros 3/ }).getAttribute("aria-current")).toBe("true");
    fireEvent.click(within(nav).getByRole("button", { name: /Terminados 1/ }));
    expect(titles()).toEqual(["Zinco"]);
    expect(screen.getByRole("heading", { level: 1, name: "Terminados" })).toBeTruthy();
  });

  it("offers the book in progress", async () => {
    await show(async () => three);
    const card = screen.getByRole("region", { name: "Continuar lendo" });
    expect(within(card).getAllByRole("button")).toHaveLength(1);
    expect(within(card).getByText("Memória")).toBeTruthy();
    expect(within(card).getByText(/25\s?%/)).toBeTruthy();
    // Only once: not in the sidebar anymore.
    expect(within(screen.getByRole("complementary")).queryByText("Memória")).toBeNull();
  });

  it("offers the last three books in progress, with the time left only when it is known", async () => {
    const reading = ["Um", "Dois", "Três", "Quatro"].map((title, at) => book(title, { status: "reading", progress: 0.5, lastOpenedAt: 10 - at }));
    const stats = { today: 0, currentStreak: 0, longestStreak: 0, weekPages: 0, days: [], books: [{ bookId: "Dois", secondsLeft: 7_500 }] };
    await show(async () => reading, "pt-BR", { getReadingStats: async () => stats });
    const names = within(screen.getByRole("region", { name: "Continuar lendo" })).getAllByRole("button").map((button) => button.getAttribute("aria-label"));
    expect(names.map((name) => name?.replace(/\s%/, "%"))).toEqual(["Continuar: Um, EPUB, 50%", "Continuar: Dois, EPUB, 50%, Faltam 2 h 5 min", "Continuar: Três, EPUB, 50%"]);
  });

  it("keeps the book in progress out of the way of a search, a filter and a shelf", async () => {
    await show(async () => three);
    const card = () => screen.queryByRole("region", { name: "Continuar lendo" });
    search("farol");
    expect(card()).toBeNull();
    search("");
    expect(card()).toBeTruthy();
    choose("Formato", "EPUB");
    expect(card()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remover: EPUB" }));
    expect(card()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Terminados/ }));
    expect(card()).toBeNull();
  });

  it("offers nothing to continue when no book is in progress", async () => {
    await show(async () => three.filter(({ status }) => status !== "reading"));
    expect(screen.queryByRole("region", { name: "Continuar lendo" })).toBeNull();
  });

  it("has only places that exist, and no choices", async () => {
    await show(async () => three);
    const sidebar = within(screen.getByRole("complementary"));
    expect(sidebar.queryAllByRole("combobox")).toEqual([]);
    for (const button of sidebar.getAllByRole<HTMLButtonElement>("button")) expect(button.disabled).toBe(false);
  });
});

describe("the format of a book", () => {
  const formats = ["pdf", "epub", "txt"] as const;
  const each = formats.map((format) => book(`Livro ${format}`, { format, status: "reading", lastOpenedAt: 1 }));

  it.each(["grid", "list"])("is on every card of the %s, and read with the title", async (layout) => {
    await show(async () => each);
    if (layout === "list") choose("Exibição", "Lista");
    for (const [index, { title }] of each.entries()) {
      const button = within(shelf()).getByRole("button", { name: title });
      const label = formats[index]?.toUpperCase();
      expect(within(button.closest("[data-book]") as HTMLElement).getAllByText(label ?? "")).toHaveLength(1);
      expect(document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent).toBe(label);
    }
  });

  it("is on the books in progress, and in their names", async () => {
    await show(async () => each);
    const card = within(screen.getByRole("region", { name: "Continuar lendo" }));
    for (const format of formats) {
      const label = format.toUpperCase();
      expect(within(card.getByRole("button", { name: new RegExp(`Livro ${format}, ${label}`) })).getByText(label)).toBeTruthy();
    }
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

  it("filters and sorts, and says which filters are on", async () => {
    await show(async () => three);
    expect(titles()).toEqual(["Memória", "Zinco", "Farol"]);
    order("Título");
    expect(titles()).toEqual(["Farol", "Memória", "Zinco"]);
    expect(screen.getByRole("button", { name: "Título" }).getAttribute("aria-pressed")).toBe("true");
    choose("Idioma do livro", "inglês");
    expect(titles()).toEqual(["Farol", "Memória"]);
    choose("Formato", "PDF");
    expect(titles()).toEqual(["Memória"]);
    expect(screen.getByRole("status").textContent).toBe("1 livro");
    fireEvent.click(screen.getByRole("button", { name: "Remover: PDF" }));
    fireEvent.click(screen.getByRole("button", { name: "Remover: inglês" }));
    expect(items()).toHaveLength(3);
  });

  it("keeps every order and filter there was in the menu", async () => {
    await show(async () => three);
    choose("Ordenar", "Progresso");
    expect(titles()).toEqual(["Zinco", "Memória", "Farol"]);
    fireEvent.click(screen.getByRole("button", { name: "Remover: Progresso" }));
    expect(screen.getByRole("button", { name: "Recentes" }).getAttribute("aria-pressed")).toBe("true");
    choose("Ordenar", "Data de importação");
    expect(screen.getByRole("button", { name: "Remover: Data de importação" })).toBeTruthy();
    choose("Estado", "Terminados");
    expect(titles()).toEqual(["Zinco"]);
  });

  it("says under each cover how far the reading is", async () => {
    await show(async () => three);
    const said = items().map((item) => item.querySelector("[data-book] > p")?.textContent?.replace(/\s%/, "%"));
    expect(said).toEqual(["25% lido", "Terminado", "Não começou"]);
  });

  it("switches between grid and list", async () => {
    await show(async () => three);
    expect(screen.queryByText("Nunca aberto")).toBeNull();
    choose("Exibição", "Lista");
    expect(screen.getByText("Nunca aberto")).toBeTruthy();
    openOptions();
    expect(screen.queryByRole("menuitem", { name: "Tamanho da capa" })).toBeNull();
  });

  it("fits more covers per row when they are small", async () => {
    await show(sampleBackend(1000).listBooks);
    const columns = () => shelf().querySelector<HTMLElement>(".grid")?.style.gridTemplateColumns.replace(/(\.\d)\d+/, "$1");
    expect(columns()).toBe("repeat(5, 144px)");
    choose("Tamanho da capa", "Pequena");
    expect(columns()).toBe("repeat(6, 116.6px)");
    choose("Tamanho da capa", "Grande");
    expect(columns()).toBe("repeat(3, 253.3px)");
  });

  it("lines a few covers up with the title, with the size of a full row", async () => {
    await show(async () => three);
    expect(shelf().querySelector<HTMLElement>(".grid")?.style.gridTemplateColumns).toBe("repeat(5, 144px)");
  });

  it("draws the right rows with other things above them in the same scroll", async () => {
    const ABOVE = 400;
    let scrolled = 0;
    vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(() => scrolled);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(800);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const top = this.getAttribute("role") === "list" ? ABOVE - scrolled : 0;
      return { top, left: 0, width: 800, height: 600 } as DOMRect;
    });
    await show(sampleBackend(1000).listBooks);
    const box = screen.getByRole("region", { name: "Biblioteca" });
    // Rows of 5 covers of 144 x 216, with 74 for the text: the 101st row starts at 400 + 100 * 290.
    scrolled = ABOVE + 100 * 290;
    await act(async () => void fireEvent.scroll(box));
    const row = items().find((item) => item.getAttribute("aria-posinset") === "501")?.closest<HTMLElement>("[role=presentation][style*=translate]");
    expect(row?.style.transform).toBe(`translateY(${100 * 290}px)`);
    expect(items().length).toBeLessThan(60);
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
    const ABOVE = 200;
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
    // The shelf is as wide as what scrolls lets it be.
    const hasScrollBar = (element: Element) => {
      const list = element.querySelector<HTMLElement>("[role=list]");
      const overflows = Number.parseFloat(list?.style.height ?? "0") + ABOVE > boxHeight;
      return element.closest(".overflow-y-scroll") !== null || overflows;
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
    expect(screen.queryByRole("button", { name: /Ordem, filtros/ })).toBeNull();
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

describe("vocabulary", () => {
  it("opens the book of a word at its passage", async () => {
    const onRead = vi.fn();
    const anchor = { cfi: "epubcfi(/6/4!/4/2)" };
    const words = [{ id: "w", word: "spice", language: "en", translation: "", toLanguage: "pt-BR", sentence: "", bookId: "Farol", bookTitle: "Farol", segment: 2, offset: 7, anchor, learned: false, createdAt: 0, updatedAt: 0 }];
    const backend = { ...sampleBackend(0), listBooks: async () => three, listWords: async () => words, openBook: async () => book("Farol") };
    function Screen() {
      const search = useLibrarySearch(backend);
      return <Library backend={backend} imports={noImports} language="pt-BR" t={messages("pt-BR")} error={null} goal={null} onGoal={() => {}} settingsPage={() => null} search={search} onRead={onRead} />;
    }
    await act(async () => {
      render(<Screen />);
    });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Vocabulário" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Ir ao trecho no livro" })));
    expect(onRead).toHaveBeenCalledWith(book("Farol"), null, { segment: 2, offset: 7, cfi: anchor.cfi });
  });
});
