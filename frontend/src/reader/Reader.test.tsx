import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary, SearchHit, SearchPage, UiLanguage } from "../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../dev/sampleBackend";
import { type MessageKey, messages } from "../i18n";
import { Reader } from "./Reader";
import type { BookLocation, BookViewControls, BookViewProps, TocItem } from "./types";

afterEach(cleanup);

const book: BookSummary = {
  id: "b1",
  title: "The Salt Road",
  author: null,
  language: "en",
  format: "epub",
  status: "reading",
  progress: 0.1,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
};

const toc: TocItem[] = [
  { label: "One", href: "one.xhtml" },
  { label: "Two", href: "two.xhtml", subitems: [{ label: "Two, part A", href: "two.xhtml#a" }] },
];

/** A view the test drives by hand. */
function fakeView() {
  const controls: BookViewControls = { goLeft: vi.fn(), goRight: vi.fn(), goTo: vi.fn(), show: vi.fn(), clearMark: vi.fn() };
  let props: BookViewProps | null = null;
  function View(next: BookViewProps) {
    props = next;
    return <div data-testid="view" />;
  }
  const view = () => {
    if (!props) throw new Error("not rendered");
    return props;
  };
  return {
    View,
    controls,
    settings: () => view().settings,
    ready: (items = toc) => act(() => view().onReady(items, controls)),
    move: (location: BookLocation) => act(() => view().onLocation(location)),
    fail: (key: MessageKey) => act(() => view().onError(key)),
  };
}

function show(language: UiLanguage = "pt-BR", backend: Backend = sampleBackend(0), shown: BookSummary = book) {
  const fake = fakeView();
  const onClose = vi.fn();
  const views = { epub: fake.View, txt: fake.View, pdf: fake.View };
  render(
    <StrictMode>
      <Reader
        backend={backend}
        book={shown}
        language={language}
        t={messages(language)}
        settings={DEFAULT_READING_SETTINGS}
        onClose={onClose}
        views={views}
      />
    </StrictMode>,
  );
  return { ...fake, onClose };
}

const panel = () => screen.queryByRole("complementary", { name: "Painel lateral" });

describe("Reader", () => {
  it("shows the title and goes back to the library", () => {
    const { onClose } = show();
    expect(screen.getByRole("heading", { level: 1, name: "The Salt Road" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Biblioteca" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("says it is opening until the view is ready", async () => {
    const { ready } = show();
    expect(screen.getByText("Abrindo o livro…")).toBeTruthy();
    await ready();
    expect(screen.queryByText("Abrindo o livro…")).toBeNull();
  });

  it("shows the chapter and the progress the view reports", async () => {
    const { ready, move } = show("en");
    await ready();
    await move({ progress: 0.42, chapter: "Two", tocHref: "two.xhtml" });
    expect(screen.getByText("Two", { selector: "header p" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Progress" }).textContent).toBe("42%");
  });

  it("lists the table of contents, marks the current entry and goes to the one clicked", async () => {
    const { ready, move, controls } = show();
    await ready();
    await move({ progress: 0.5, chapter: "Two, part A", tocHref: "two.xhtml#a" });
    const list = within(screen.getByRole("tabpanel", { name: "Sumário" }));
    expect(list.getByRole("button", { name: "Two, part A" }).getAttribute("aria-current")).toBe("location");
    expect(list.getByRole("button", { name: "One" }).getAttribute("aria-current")).toBeNull();
    fireEvent.click(list.getByRole("button", { name: "One" }));
    expect(controls.goTo).toHaveBeenCalledExactlyOnceWith("one.xhtml");
  });

  it("says so when the book has no table of contents", async () => {
    const { ready } = show();
    await ready([]);
    expect(screen.getByText("Este livro não tem sumário.")).toBeTruthy();
  });

  it("keeps AI and notes as tabs that are not available yet", () => {
    show();
    expect(screen.getByRole("tab", { name: "IA" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("tab", { name: "Notas" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("tab", { name: "Sumário" }).getAttribute("aria-selected")).toBe("true");
  });

  it("hides and shows the side panel", () => {
    show();
    const toggle = screen.getByRole("button", { name: "Painel lateral" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(panel()).toBeNull();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(panel()).toBeTruthy();
  });

  it("has the tools of the bar in place, disabled until they exist", () => {
    show();
    for (const name of ["Par de idiomas", "Marcador", "Canvas", "Tela cheia"]) {
      expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
    }
  });

  it("turns the page with the arrow keys", async () => {
    const { ready, controls } = show();
    await ready();
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(controls.goRight).toHaveBeenCalledOnce();
    expect(controls.goLeft).toHaveBeenCalledOnce();
  });

  it("leaves the arrow keys to the tabs and to modified shortcuts", async () => {
    const { ready, controls } = show();
    await ready();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Sumário" }), { key: "ArrowRight" });
    fireEvent.keyDown(document.body, { key: "ArrowRight", altKey: true });
    expect(controls.goRight).not.toHaveBeenCalled();
  });

  it("shows the error of the view in words", async () => {
    const { fail } = show();
    await fail("errorBookNotOpened");
    expect(screen.getByRole("alert").textContent).toBe("Não foi possível abrir este livro.");
    expect(screen.queryByText("Abrindo o livro…")).toBeNull();
  });
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("reading settings", () => {
  it("changes the page at once and saves every change", async () => {
    const backend = sampleBackend(0);
    const save = vi.spyOn(backend, "setReadingSettings");
    const { settings } = show("pt-BR", backend);
    fireEvent.click(button("Ajustes de leitura"));
    fireEvent.click(button("Aumentar: Tamanho"));
    fireEvent.click(button("Aumentar: Tamanho"));
    fireEvent.click(screen.getByRole("radio", { name: "Sépia" }));
    fireEvent.click(screen.getByRole("radio", { name: "Sem serifa" }));
    const expected = { ...DEFAULT_READING_SETTINGS, fontSize: 20, pageTheme: "sepia", font: "sans" };
    expect(settings()).toEqual(expected);
    await vi.waitFor(() => expect(save).toHaveBeenLastCalledWith(expected));
    expect(save).toHaveBeenCalledTimes(4);
  });

  it("stops at the limits", () => {
    show();
    fireEvent.click(button("Ajustes de leitura"));
    for (let press = 0; press < 10; press++) fireEvent.click(button("Diminuir: Largura"));
    expect(screen.getByRole("group", { name: "Largura" }).textContent).toContain("480 px");
    expect(button("Diminuir: Largura").hasAttribute("disabled")).toBe(true);
  });

  it("only offers the zoom for a PDF", () => {
    const { settings } = show("pt-BR", sampleBackend(0), { ...book, format: "pdf" });
    fireEvent.click(button("Ajustes de leitura"));
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(button("Aumentar: Zoom"));
    expect(settings().pdfZoom).toBe(110);
  });

  it("says when a change was not saved", async () => {
    const backend = { ...sampleBackend(0), setReadingSettings: () => Promise.reject({ code: "preferences_not_saved" }) };
    show("pt-BR", backend);
    fireEvent.click(button("Ajustes de leitura"));
    fireEvent.click(button("Aumentar: Tamanho"));
    expect((await screen.findByRole("alert")).textContent).toContain("não foi possível salvá-la");
  });

  it("closes when the click lands in the book, and injects no <style>", () => {
    const styles = document.querySelectorAll("style").length;
    show();
    fireEvent.click(button("Ajustes de leitura"));
    expect(screen.getByRole("dialog", { name: "Ajustes de leitura" })).toBeTruthy();
    expect(document.querySelectorAll("style").length).toBe(styles);
    fireEvent.blur(window);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("search in the book", () => {
  const hit = (segment: number, match = "coração"): SearchHit => ({
    locator: { segment, offset: 0 },
    snippet: { before: "meu ", match, after: " bate" },
  });

  function searching(...pages: SearchPage[]) {
    const backend = sampleBackend(0);
    const search = vi.spyOn(backend, "searchBook");
    for (const page of pages) search.mockResolvedValueOnce(page);
    const shown = show("pt-BR", backend, { ...book, format: "pdf" });
    shown.ready();
    fireEvent.click(button("Buscar no livro"));
    const field = screen.getByRole("searchbox", { name: "Buscar no livro" });
    const submit = (query: string) => {
      fireEvent.change(field, { target: { value: query } });
      fireEvent.submit(field);
    };
    return { ...shown, search, field, submit };
  }
  const results = () => within(screen.getByRole("list", { name: "Resultados da busca" })).getAllByRole("button");

  it("lists the results, marks the term and goes to the first", async () => {
    const { submit, search, controls } = searching({ hits: [hit(2), hit(2, "Coração"), hit(2)], nextCursor: null });
    submit("coracao");
    await screen.findByText("1 de 3");
    expect(search).toHaveBeenCalledExactlyOnceWith("b1", "coracao", null);
    expect(results()[0]?.querySelector("mark")?.textContent).toBe("coração");
    expect(results()[0]?.textContent).toBe("Página 3meu coração bate");
    expect(controls.show).toHaveBeenLastCalledWith(hit(2), 0);
    // The second with the same text in the page, not the third result of it.
    fireEvent.click(results()[2] as HTMLElement);
    expect(controls.show).toHaveBeenLastCalledWith(hit(2), 1);
  });

  it("walks the results and loads the next page when they end", async () => {
    const { submit, search, controls } = searching(
      { hits: [hit(1)], nextCursor: "4.0" },
      { hits: [hit(4)], nextCursor: null },
    );
    submit("coração");
    await screen.findByText("1 de 1+");
    expect(button("Resultado anterior").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("Próximo resultado"));
    await screen.findByText("2 de 2");
    expect(search).toHaveBeenLastCalledWith("b1", "coração", "4.0");
    expect(controls.show).toHaveBeenLastCalledWith(hit(4), 0);
    expect(button("Próximo resultado").hasAttribute("disabled")).toBe(true);
    fireEvent.click(button("Resultado anterior"));
    expect(controls.show).toHaveBeenLastCalledWith(hit(1), 0);
  });

  it("drops the answer to an old query", async () => {
    const { submit, search } = searching();
    let answerOld: (page: SearchPage) => void = () => {};
    search.mockImplementationOnce(() => new Promise((resolve) => (answerOld = resolve)));
    search.mockResolvedValueOnce({ hits: [hit(7)], nextCursor: null });
    submit("velha");
    submit("nova");
    await screen.findByText("1 de 1");
    await act(async () => answerOld({ hits: [hit(1), hit(2)], nextCursor: null }));
    expect(results()).toHaveLength(1);
  });

  it("says when nothing was found and when the search failed", async () => {
    const { submit, search } = searching({ hits: [], nextCursor: null });
    submit("  ");
    expect(search).not.toHaveBeenCalled();
    submit("xyz");
    expect(await screen.findByText("Nada encontrado neste livro.")).toBeTruthy();
    search.mockRejectedValueOnce({ code: "search_query_too_long" });
    submit("xyz");
    expect((await screen.findByRole("alert")).textContent).toBe("Esta busca é longa demais.");
  });

  it("closes with Escape and clears the mark", () => {
    const { field, controls } = searching();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(controls.clearMark).toHaveBeenCalled();
  });
});
