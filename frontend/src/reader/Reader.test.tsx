import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary, SearchHit, SearchPage, UiLanguage } from "../contracts";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../dev/sampleBackend";
import { type MessageKey, messages } from "../i18n";
import { Reader } from "./Reader";
import type { BookLocation, BookViewControls, BookViewProps, TocItem } from "./types";
import { chooseTool, toolItem } from "./testTools";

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
  const controls: BookViewControls = { goLeft: vi.fn(), goRight: vi.fn(), goTo: vi.fn(),
    goToPage: vi.fn(() => true),
    goToProgress: vi.fn(),
    zoom: vi.fn(),
    goToPlace: vi.fn(),
    place: vi.fn(() => ({ cfi: "epubcfi(/6/4)", segment: 1, offset: 40, quote: "Era  uma\nvez" })),
    savePosition: vi.fn(async () => {}),
    show: vi.fn(),
    clearMark: vi.fn(),
    clearSelection: vi.fn(),
    focus: vi.fn(),
    nextHighlight: vi.fn(() => null),
  };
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
    move: (location: Omit<BookLocation, "visible" | "page"> & Partial<BookLocation>, start = 40, end = 90) =>
      act(() => view().onLocation({ page: null, ...location, visible: { start: { segment: 1, offset: start }, end: { segment: 1, offset: end } } })),
    link: (href: string) => act(() => view().onExternalLink(href)),
    view,
    fail: (key: MessageKey) => act(() => view().onError(key)),
  };
}

function show(language: UiLanguage = "pt-BR", backend: Backend = sampleBackend(0), shown: BookSummary = book, settings = DEFAULT_READING_SETTINGS) {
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
        settings={settings}
        onClose={onClose}
        views={views}
      />
    </StrictMode>,
  );
  return { ...fake, onClose };
}

const panel = () => screen.queryByRole("complementary", { name: "Painel lateral" });
/** A book opens without it. */
const openPanel = () => fireEvent.click(screen.getByRole("button", { name: "Painel lateral" }));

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
    openPanel();
    await move({ progress: 0.5, chapter: "Two, part A", tocHref: "two.xhtml#a" });
    const list = within(screen.getByRole("tabpanel", { name: "Sumário" }));
    expect(list.getByRole("button", { name: "Two, part A" }).getAttribute("aria-current")).toBe("location");
    expect(list.getByRole("button", { name: "One" }).getAttribute("aria-current")).toBeNull();
    fireEvent.click(list.getByRole("button", { name: "One" }));
    expect(controls.goTo).toHaveBeenCalledExactlyOnceWith("one.xhtml");
  });

  it("shows the page of each entry once the view knows them, and says when they are estimated", async () => {
    const fake = show();
    await fake.ready();
    openPanel();
    const list = within(screen.getByRole("tabpanel", { name: "Sumário" }));
    expect(list.getByRole("button", { name: "One" })).toBeTruthy();
    const paged: TocItem[] = [
      { label: "One", href: "one.xhtml", page: "1" },
      { label: "Two", href: "two.xhtml", page: "12", subitems: [{ label: "Two, part A", href: "two.xhtml#a", page: null }] },
    ];
    await act(() => fake.view().onToc(paged));
    await fake.move({ progress: 0.5, chapter: "Two", tocHref: "two.xhtml", page: { current: "13", last: "40", approximate: true } });
    const two = list.getByRole("button", { name: "Two, Página 12" });
    expect(two.getAttribute("aria-current")).toBe("location");
    expect(list.getByRole("button", { name: "Two, part A" })).toBeTruthy();
    expect(screen.getByText("Páginas aproximadas, calculadas pelo tamanho do texto.")).toBeTruthy();
    await fake.move({ progress: 0.5, chapter: "Two", tocHref: "two.xhtml", page: { current: "xii", last: "40", approximate: false } });
    expect(screen.queryByText("Páginas aproximadas, calculadas pelo tamanho do texto.")).toBeNull();
  });

  it("says so when the book has no table of contents", async () => {
    const { ready } = show();
    await ready([]);
    openPanel();
    expect(screen.getByText("Este livro não tem sumário.")).toBeTruthy();
  });

  it("has the AI, notes and contents tabs available", () => {
    show();
    openPanel();
    expect(screen.getByRole("tab", { name: "IA" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("tab", { name: /Destaques e notas/ }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("tab", { name: "Sumário" }).getAttribute("aria-selected")).toBe("true");
  });

  it("lists the highlights and notes in their tab, and a click goes to the passage", async () => {
    const backend = sampleBackend(0);
    const place = { segment: 2, offset: 40, anchor: { cfi: "epubcfi(/6/6!/4/2,/1:0,/1:5)" }, quote: "Velas", prefix: "", suffix: "" };
    await backend.createHighlight("b1", place, "pink", "Reler");
    await backend.createNote("b1", null, "Do livro todo");
    const { controls, ready } = show("pt-BR", backend);
    ready();
    openPanel();
    fireEvent.click(await screen.findByRole("tab", { name: "Destaques e notas 2" }));
    const tab = screen.getByRole("tab", { name: "Destaques e notas 2" });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    const list = screen.getByRole("tabpanel", { name: "Destaques e notas 2" });
    fireEvent.click(within(list).getByRole("button", { name: /Velas/ }));
    expect(controls.goToPlace).toHaveBeenCalledExactlyOnceWith({ segment: 2, offset: 40, cfi: place.anchor.cfi });
    // The tab stays chosen when the panel comes back.
    fireEvent.click(screen.getByRole("button", { name: "Painel lateral" }));
    fireEvent.click(screen.getByRole("button", { name: "Painel lateral" }));
    expect(screen.getByRole("tab", { name: "Destaques e notas 2" }).getAttribute("aria-selected")).toBe("true");
  });

  it("opens a book without the side panel, and shows and hides it", () => {
    show();
    const toggle = screen.getByRole("button", { name: "Painel lateral" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(panel()).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(panel()).toBeNull();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(panel()).toBeTruthy();
  });

  it("has no tool that does nothing yet", async () => {
    const { ready } = show();
    await ready();
    const header = within(screen.getByRole("banner"));
    expect(header.getAllByRole("button").filter((each) => each.hasAttribute("disabled")).map((each) => each.getAttribute("aria-label"))).toEqual(["Voltar ao lugar anterior", "Avançar ao lugar seguinte"]);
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
    openPanel();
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

const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));

describe("reading settings", () => {
  const settingsPanel = () => screen.queryByRole("complementary", { name: "Ajustes de leitura" });

  it("opens in the place of the side panel and changes the page at once, saving every change", async () => {
    const backend = sampleBackend(0);
    const save = vi.spyOn(backend, "setReadingSettings");
    const { settings } = show("pt-BR", backend);
    openPanel();
    const toggle = button("Ajustes de leitura");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(settingsPanel()).toBeTruthy();
    expect(panel()).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Sem serifa" }));
    fireEvent.change(screen.getByRole("slider", { name: "Tamanho da letra" }), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("radio", { name: "Grande" }));
    tab("Tema");
    fireEvent.click(screen.getByRole("radio", { name: "Sépia" }));
    tab("Layout");
    fireEvent.click(screen.getByRole("radio", { name: "Estreita" }));
    fireEvent.click(screen.getByRole("radio", { name: "Duas" }));
    const expected = { ...DEFAULT_READING_SETTINGS, font: "sans", fontSize: 20, pageTheme: "sepia", lineSpacing: 200, columnWidth: 560, columns: "two" };
    expect(settings()).toEqual(expected);
    await vi.waitFor(() => expect(save).toHaveBeenLastCalledWith(expected));
    expect(save).toHaveBeenCalledTimes(6);
    fireEvent.click(toggle);
    expect(settingsPanel()).toBeNull();
    // The table of contents was open before.
    expect(panel()).toBeTruthy();
  });

  it("shows the current choices, the closest card when a saved value has none of its own", () => {
    const backend = sampleBackend(0);
    show("pt-BR", backend, book, { ...DEFAULT_READING_SETTINGS, lineSpacing: 170, columnWidth: 960, fontSize: 24 });
    fireEvent.click(button("Ajustes de leitura"));
    const checked = (name: string) => (screen.getByRole("radio", { name }) as HTMLInputElement).checked;
    expect(checked("Com serifa")).toBe(true);
    expect(checked("Médio")).toBe(true);
    const slider = screen.getByRole("slider", { name: "Tamanho da letra" });
    expect([slider.getAttribute("min"), slider.getAttribute("max"), slider.getAttribute("aria-valuetext")]).toEqual(["14", "32", "24 px"]);
    tab("Layout");
    expect(checked("Larga")).toBe(true);
    expect(checked("Uma")).toBe(true);
    tab("Tema");
    expect(checked("Branco")).toBe(true);
  });

  it("picks a custom page color from the ready ones or any other", () => {
    const { settings } = show();
    fireEvent.click(button("Ajustes de leitura"));
    tab("Tema");
    expect(screen.queryByRole("radiogroup", { name: "Cor personalizada" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Personalizada" }));
    expect(settings()).toMatchObject({ pageTheme: "custom", customColor: DEFAULT_READING_SETTINGS.customColor });
    const picker = within(screen.getByRole("radiogroup", { name: "Cor personalizada" }));
    fireEvent.click(picker.getByRole("radio", { name: "#1e2a3b" }));
    expect(settings().customColor).toBe("#1e2a3b");
    fireEvent.input(picker.getByLabelText("Outra cor"), { target: { value: "#aa3355" } });
    expect(settings().customColor).toBe("#aa3355");
    // Another theme keeps the color for later.
    fireEvent.click(screen.getByRole("radio", { name: "Preto" }));
    expect(settings()).toMatchObject({ pageTheme: "dark", customColor: "#aa3355" });
  });

  it("chooses the colors of the lines, which start off", () => {
    const { settings } = show();
    fireEvent.click(button("Ajustes de leitura"));
    tab("Tema");
    expect(settings().lineMode).toBe("off");
    fireEvent.click(screen.getByRole("radio", { name: "Gradiente" }));
    expect(settings().lineMode).toBe("gradient");
    fireEvent.click(screen.getByRole("radio", { name: "3 cores" }));
    expect(settings()).toMatchObject({ lineMode: "three", lineTrio: ["#1d4ed8", "#9a3412", "#15803d"] });
  });

  it("closes with its button and with Escape, giving back the panel that was open", () => {
    show();
    openPanel();
    fireEvent.click(button("Ajustes de leitura"));
    fireEvent.click(within(settingsPanel() as HTMLElement).getByRole("button", { name: "Fechar" }));
    expect(settingsPanel()).toBeNull();
    expect(panel()).toBeTruthy();
    fireEvent.click(button("Painel lateral"));
    expect(panel()).toBeNull();
    fireEvent.click(button("Ajustes de leitura"));
    key("Escape");
    expect(settingsPanel()).toBeNull();
    expect(panel()).toBeNull();
  });

  it("has five tabs for an EPUB, and every choice of each one is kept", () => {
    const { settings } = show();
    fireEvent.click(button("Ajustes de leitura"));
    expect(screen.getAllByRole("tab").map(({ textContent }) => textContent)).toEqual(["Fonte", "Layout", "Tema", "Comportamento", "Conforto"]);
    expect(screen.getByRole("tab", { name: "Fonte" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(button("Mais: Peso"));
    expect(settings().fontWeight).toBe(450);
    fireEvent.click(screen.getByRole("radio", { name: "Do livro" }));
    expect(settings().font).toBe("book");
    // The book's own font may not have other weights.
    expect(screen.queryByRole("slider", { name: "Peso" })).toBeNull();
    tab("Layout");
    fireEvent.change(screen.getByRole("slider", { name: "Margens" }), { target: { value: "120" } });
    expect(settings().pageMargin).toBe(120);
    expect(button("Mais: Margens").hasAttribute("disabled")).toBe(true);
    tab("Tema");
    for (const [name, pageTheme] of [["Cinza", "gray"], ["Alto contraste", "contrast"]] as const) {
      fireEvent.click(screen.getByRole("radio", { name }));
      expect(settings().pageTheme).toBe(pageTheme);
    }
  });

  it("lists the shortcuts, and offers the clicks on the sides only when turning pages", () => {
    const { settings } = show();
    fireEvent.click(button("Ajustes de leitura"));
    tab("Comportamento");
    expect(screen.getByText("Virar a página")).toBeTruthy();
    const clicks = screen.getByRole("switch", { name: "Clicar nas laterais para virar" }) as HTMLInputElement;
    expect(clicks.checked).toBe(true);
    fireEvent.click(clicks);
    expect(settings().clickToTurn).toBe(false);
    fireEvent.click(screen.getByRole("radio", { name: "Rolagem" }));
    expect(settings()).toMatchObject({ textFlow: "scroll", pdfFlow: "scroll" });
    expect(screen.queryByRole("switch", { name: "Clicar nas laterais para virar" })).toBeNull();
    // This one is for both ways.
    fireEvent.click(screen.getByRole("switch", { name: "Barras sempre visíveis" }));
    expect(settings().barsAlwaysVisible).toBe(true);
    // One long column.
    tab("Layout");
    expect(screen.queryByRole("radio", { name: "Duas" })).toBeNull();
  });

  it("shows for a PDF only what works in a PDF", () => {
    const { settings } = show("pt-BR", sampleBackend(0), { ...book, format: "pdf" });
    fireEvent.click(button("Ajustes de leitura"));
    expect(screen.getAllByRole("tab").map(({ textContent }) => textContent)).toEqual(["Layout", "Tema", "Comportamento", "Conforto"]);
    fireEvent.click(screen.getByRole("radio", { name: "Largura" }));
    expect(settings().pdfFit).toBe("width");
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Zoom" }));
    fireEvent.click(button("Mais: Zoom"));
    expect(settings()).toMatchObject({ pdfFit: "zoom", pdfZoom: 105 });
    fireEvent.click(screen.getByRole("radio", { name: "Duas" }));
    expect(settings()).toMatchObject({ pdfPages: "two", columns: "one" });
    tab("Tema");
    expect(screen.queryByRole("switch")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Escuro" }));
    fireEvent.click(screen.getByRole("switch", { name: "Manter as cores das imagens" }));
    expect(settings()).toMatchObject({ pdfTheme: "dark", pdfKeepImages: false, pageTheme: "light" });
    tab("Comportamento");
    fireEvent.click(screen.getByRole("radio", { name: "Páginas" }));
    expect(settings()).toMatchObject({ pdfFlow: "pages", textFlow: "pages" });
    expect(screen.getByRole("switch", { name: "Clicar nas laterais para virar" })).toBeTruthy();
  });

  it("says when a change was not saved", async () => {
    const backend = { ...sampleBackend(0), setReadingSettings: () => Promise.reject({ code: "preferences_not_saved" }) };
    show("pt-BR", backend);
    fireEvent.click(button("Ajustes de leitura"));
    tab("Tema");
    fireEvent.click(screen.getByRole("radio", { name: "Preto" }));
    expect((await screen.findByRole("alert")).textContent).toContain("não foi possível salvá-la");
  });

  it("speaks English too", () => {
    show("en");
    fireEvent.click(screen.getByRole("button", { name: "Reading settings" }));
    const has = (names: string[]) => names.forEach((name) => expect(screen.getByRole("radio", { name })).toBeTruthy());
    has(["Serif", "Small"]);
    expect(screen.getByRole("slider", { name: "Text size" })).toBeTruthy();
    tab("Layout");
    has(["Wide", "One", "Two", "Automatic"]);
    tab("Theme");
    has(["White", "Sepia", "Gray", "Black", "High contrast", "Custom"]);
  });
});

const key = (name: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.body, { key: name, ...init });

describe("Ctrl with the mouse wheel", () => {
  /** Whether the WebView would have zoomed the page. */
  const wheel = (deltaY: number, ctrlKey = true, deltaMode = 0) => fireEvent.wheel(document.body, { deltaY, ctrlKey, deltaMode });

  it("changes the size of the text of an EPUB, a notch at a time, within the limits, and saves it", async () => {
    const backend = sampleBackend(0);
    const save = vi.spyOn(backend, "setReadingSettings");
    const { settings } = show("pt-BR", backend, book, { ...DEFAULT_READING_SETTINGS, fontSize: 18 });
    expect(wheel(-100)).toBe(false);
    expect(settings().fontSize).toBe(20);
    wheel(100);
    wheel(100);
    expect(settings().fontSize).toBe(16);
    for (let notch = 0; notch < 5; notch++) wheel(100);
    expect(settings().fontSize).toBe(14);
    await vi.waitFor(() => expect(save).toHaveBeenLastCalledWith({ ...DEFAULT_READING_SETTINGS, fontSize: 14 }));
    // Nothing left to change: nothing to save.
    expect(save).toHaveBeenCalledTimes(4);
    for (let notch = 0; notch < 12; notch++) wheel(-3, true, 1);
    expect(settings().fontSize).toBe(32);
  });

  it("adds up the small steps of a touchpad, and starts over when it turns back", () => {
    const { settings } = show();
    for (const deltaY of [-20, -20, 20, -20, -20]) wheel(deltaY);
    expect(settings().fontSize).toBe(DEFAULT_READING_SETTINGS.fontSize);
    wheel(-20);
    expect(settings().fontSize).toBe(DEFAULT_READING_SETTINGS.fontSize + 2);
  });

  it("zooms a PDF by the same steps as Ctrl + and Ctrl −", () => {
    const { settings, controls, ready } = show("pt-BR", sampleBackend(0), { ...book, format: "pdf" });
    ready();
    wheel(-100);
    // The view knows the size on screen; PdfWindow.test.tsx checks the steps.
    expect(controls.zoom).toHaveBeenLastCalledWith(1);
    wheel(100);
    expect(controls.zoom).toHaveBeenLastCalledWith(-1);
    expect(settings()).toEqual(DEFAULT_READING_SETTINGS);
  });

  it("leaves the wheel alone without Ctrl", () => {
    const { settings } = show();
    expect(wheel(-100, false)).toBe(true);
    expect(settings()).toEqual(DEFAULT_READING_SETTINGS);
  });
});
const here = { progress: 0.42, chapter: "Two", tocHref: "two.xhtml" };

describe("bookmarks", () => {
  it("marks the place on screen, lists it, goes back to it and unmarks it", async () => {
    const backend = sampleBackend(0);
    const add = vi.spyOn(backend, "addBookmark");
    const { ready, move, controls } = show("pt-BR", backend);
    ready();
    move(here);
    openPanel();
    fireEvent.click(screen.getByRole("tab", { name: "Marcadores" }));
    expect(screen.getByText("Nenhum marcador ainda.")).toBeTruthy();
    const toggle = button("Marcador");
    await act(async () => fireEvent.click(toggle));
    const place = { cfi: "epubcfi(/6/4)", segment: 1, offset: 40, quote: "Era uma vez", label: "Two" };
    expect(add).toHaveBeenCalledExactlyOnceWith("b1", place);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");

    move(here, 90, 140);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button(/^Two ?Era uma vez$/));
    expect(controls.goToPlace).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(place));

    move(here, 30, 80);
    await act(async () => void key("d", { ctrlKey: true }));
    expect(screen.getByText("Nenhum marcador ainda.")).toBeTruthy();
    expect(await backend.listBookmarks("b1")).toEqual([]);
  });

  it("adds one bookmark, however fast the clicks are", async () => {
    const backend = sampleBackend(0);
    const { ready, move } = show("pt-BR", backend);
    ready();
    move(here);
    await act(async () => {
      fireEvent.click(button("Marcador"));
      fireEvent.click(button("Marcador"));
      key("d", { ctrlKey: true, repeat: true });
    });
    expect(await backend.listBookmarks("b1")).toHaveLength(1);
  });

  it("names a PDF bookmark by its page and says when it failed", async () => {
    const backend = sampleBackend(0);
    await backend.addBookmark("b1", { cfi: "", segment: 6, offset: 0, quote: "", label: null });
    vi.spyOn(backend, "deleteBookmark").mockRejectedValue({ code: "storage_unavailable" });
    show("pt-BR", backend, { ...book, format: "pdf" });
    openPanel();
    fireEvent.click(screen.getByRole("tab", { name: "Marcadores" }));
    expect(await screen.findByRole("button", { name: "Página 7" })).toBeTruthy();
    await act(async () => fireEvent.click(button("Remover marcador")));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(button("Página 7")).toBeTruthy();
  });
});

describe("going around", () => {
  const field = (name: "Página" | "Porcentagem") => screen.getByRole<HTMLInputElement>("textbox", { name });
  const type = (name: "Página" | "Porcentagem", value: string) => fireEvent.change(field(name), { target: { value } });
  const goToField = () => screen.queryByRole("dialog", { name: "Ir para" });
  const estimated = { current: "12", last: "40", approximate: true };

  it("goes to a page of a PDF, with the button or with Enter", () => {
    const { ready, move, controls } = show("pt-BR", sampleBackend(0), { ...book, format: "pdf" });
    ready([]);
    move({ progress: 0.2, chapter: null, tocHref: null, page: { current: "7", last: "30", approximate: false } });
    expect(screen.getByRole("status", { name: "Progresso" }).textContent).toBe("Página 7 de 30 · 20%");
    key("g", { ctrlKey: true });
    expect(screen.queryByRole("radio")).toBeNull();
    expect(field("Página").value).toBe("7");
    expect(document.activeElement).toBe(field("Página"));
    type("Página", "12");
    fireEvent.click(button("Ir"));
    expect(controls.goToPage).toHaveBeenLastCalledWith("12");
    expect(goToField()).toBeNull();

    key("g", { ctrlKey: true });
    type("Página", "13");
    fireEvent.submit(field("Página"));
    expect(controls.goToPage).toHaveBeenLastCalledWith("13");
    expect(controls.goToProgress).not.toHaveBeenCalled();
  });

  it("says when the book does not have the page, and stays open", () => {
    const { ready, move, controls } = show();
    vi.mocked(controls.goToPage).mockReturnValue(false);
    ready();
    move({ ...here, page: estimated });
    key("g", { ctrlKey: true });
    fireEvent.click(screen.getByRole("radio", { name: "Página" }));
    type("Página", "41");
    fireEvent.click(button("Ir"));
    expect(screen.getByRole("alert").textContent).toBe("Este livro não tem essa página.");
    expect(goToField()).toBeTruthy();
    type("Página", "40");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lets an EPUB go by page or by percentage, and remembers which", () => {
    const { ready, move, controls } = show();
    ready();
    move({ ...here, page: estimated });
    expect(screen.getByRole("status", { name: "Progresso" }).textContent).toBe("Página aproximada 12 de 40 · 42%");
    key("g", { ctrlKey: true });
    fireEvent.click(screen.getByRole("radio", { name: "Porcentagem" }));
    expect(screen.queryByText(/aproximada\./)).toBeNull();
    expect(field("Porcentagem").value).toBe("42");
    for (const wrong of ["150", "-1", "x", ""]) {
      type("Porcentagem", wrong);
      fireEvent.submit(field("Porcentagem"));
      expect(screen.getByRole("alert").textContent).toBe("Use um número de 0 a 100.");
    }
    expect(controls.goToProgress).not.toHaveBeenCalled();
    type("Porcentagem", "12,5");
    fireEvent.submit(field("Porcentagem"));
    expect(controls.goToProgress).toHaveBeenCalledExactlyOnceWith(0.125);
    expect(goToField()).toBeNull();

    // Another book, later: still the percentage.
    cleanup();
    const other = show("pt-BR", sampleBackend(0), { ...book, format: "txt" });
    other.ready([]);
    other.move({ ...here, page: estimated });
    key("g", { ctrlKey: true });
    expect(field("Porcentagem").value).toBe("42");
    fireEvent.click(screen.getByRole("radio", { name: "Página" }));
    expect(screen.getByText("Página aproximada. Calculada pelo tamanho do texto.")).toBeTruthy();
  });

  it("shows the publisher's pages as they are", () => {
    const { ready, move, controls } = show();
    ready();
    move({ ...here, page: { current: "xii", last: "320", approximate: false } });
    expect(screen.getByRole("status", { name: "Progresso" }).textContent).toBe("Página xii de 320 · 42%");
    key("g", { ctrlKey: true });
    expect(field("Página").value).toBe("xii");
    expect(screen.queryByText(/aproximada/)).toBeNull();
    type("Página", "xiv");
    fireEvent.submit(field("Página"));
    expect(controls.goToPage).toHaveBeenCalledExactlyOnceWith("xiv");
  });

  it("goes by percentage while the pages are not known", () => {
    const { ready, move } = show();
    ready();
    move(here);
    key("g", { ctrlKey: true });
    expect(field("Porcentagem").value).toBe("42");
    expect(screen.queryByRole("radio")).toBeNull();
    // They arrive while the user types.
    type("Porcentagem", "5");
    move({ ...here, page: estimated });
    expect(field("Porcentagem").value).toBe("5");
    expect(screen.getByRole("radio", { name: "Página" })).toBeTruthy();
  });

  it("closes the field when the click lands in the book, so Ctrl+G works again", () => {
    const { ready, move } = show();
    ready();
    move(here);
    key("g", { ctrlKey: true });
    expect(screen.getByRole("dialog", { name: "Ir para" })).toBeTruthy();
    // The click goes to the book's frame: all the app hears is the window losing the focus.
    fireEvent.blur(window);
    expect(screen.queryByRole("dialog")).toBeNull();
    key("g", { ctrlKey: true });
    expect(document.activeElement).toBe(field("Porcentagem"));
  });

  it("does not open the field before the book is on screen", () => {
    const { ready, move } = show();
    key("g", { ctrlKey: true });
    ready();
    move(here);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("saves the position before telling that everything until here was read", async () => {
    const backend = sampleBackend(0);
    const order: string[] = [];
    vi.spyOn(backend, "markReadUntilHere").mockImplementation(async (id) => void order.push(`mark ${id}`));
    const { ready, move, controls } = show("pt-BR", backend);
    vi.mocked(controls.savePosition).mockImplementation(async () => void order.push("save"));
    ready();
    move(here);
    await chooseTool("Já li até aqui");
    expect(order).toEqual(["save", "mark b1"]);
    // The menu stays open to say so.
    expect(toolItem("Marcado como lido até aqui").getAttribute("aria-disabled")).toBe("true");
    move({ ...here, progress: 0.5 });
    expect(toolItem("Já li até aqui").getAttribute("aria-disabled")).toBeNull();
  });

  it("does not mark as read when the position was not saved", async () => {
    const backend = sampleBackend(0);
    const mark = vi.spyOn(backend, "markReadUntilHere");
    const { ready, move, controls } = show("pt-BR", backend);
    vi.mocked(controls.savePosition).mockRejectedValue({ code: "storage_unavailable" });
    ready();
    move(here);
    await chooseTool("Já li até aqui");
    expect(mark).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});

describe("the AI panel", () => {
  it("saves the page on screen at once when the user goes there: a note of the AI goes on it", async () => {
    const { ready, controls } = show();
    await ready();
    vi.mocked(controls.savePosition).mockRejectedValue({ code: "storage_unavailable" });
    openPanel();
    fireEvent.click(screen.getByRole("tab", { name: "IA" }));
    const ai = await screen.findByRole("tabpanel", { name: "IA" });
    vi.mocked(controls.savePosition).mockClear();
    await act(async () => void fireEvent.pointerDown(ai));
    expect(controls.savePosition).toHaveBeenCalledOnce();
  });
});

describe("full screen", () => {
  it("is the last thing Escape closes", async () => {
    const backend = sampleBackend(0);
    const full = vi.spyOn(backend, "setFullScreen").mockResolvedValue();
    const { ready, move } = show("pt-BR", backend);
    ready();
    move(here);
    await act(async () => void key("F11"));
    expect(full).toHaveBeenLastCalledWith(true);
    key("f", { ctrlKey: true });
    expect(screen.getByRole("searchbox")).toBeTruthy();

    key("Escape");
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(full).toHaveBeenCalledTimes(1);
    await act(async () => void key("Escape"));
    expect(full).toHaveBeenLastCalledWith(false);
  });

  it("leaves the full screen when the reader closes", async () => {
    const backend = sampleBackend(0);
    const full = vi.spyOn(backend, "setFullScreen").mockResolvedValue();
    show("pt-BR", backend);
    await chooseTool("Tela cheia");
    cleanup();
    expect(full.mock.calls).toEqual([[true], [false]]);
  });
});

describe("notes of the book", () => {
  const note = () => ({
    mark: "1",
    paragraphs: [[{ text: "See ", italic: false, bold: false }, { text: "<b>The Sea</b>", italic: true, bold: false }]],
    rect: new DOMRect(100, 100, 10, 10),
    go: vi.fn(),
  });

  it("open over the page as plain text, and Escape closes them before anything else", () => {
    const { ready, view, controls } = show();
    ready();
    openPanel();
    act(() => view().onFootnote?.(note()));
    const balloon = screen.getByRole("dialog", { name: "Nota do livro 1" });
    expect(balloon.querySelector("p")?.textContent).toBe("See <b>The Sea</b>");
    expect(balloon.querySelector("b")).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(controls.focus).toHaveBeenCalled();
    expect(panel()).toBeTruthy();
  });

  it("go to the note itself when asked, and close with a click in the book", () => {
    const { ready, view } = show();
    ready();
    const shown = note();
    act(() => view().onFootnote?.(shown));
    fireEvent.click(button("Ir para a nota"));
    expect(shown.go).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => view().onFootnote?.(shown));
    fireEvent.blur(window);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("time left in the chapter", () => {
  const footer = () => document.querySelector("footer")?.textContent;

  it("comes from the pace of the user in this book", async () => {
    const backend = sampleBackend(0);
    const stats = await backend.getReadingStats();
    // One hour for the 60% left of the book: the 10% left of the chapter take ten minutes.
    vi.spyOn(backend, "getReadingStats").mockResolvedValue({ ...stats, books: [{ bookId: book.id, secondsLeft: 3600 }] });
    const { ready, move } = show("pt-BR", backend);
    ready();
    // The book engine may not have a size yet.
    move({ ...here, progress: Number.NaN, chapterEnd: 0.5 });
    await act(async () => {});
    expect(footer()).not.toContain("no capítulo");
    move({ ...here, progress: 0.4, chapterEnd: 0.5 });
    await vi.waitFor(() => expect(footer()).toContain("Faltam cerca de 10 min no capítulo"));
    move({ ...here, progress: 0.45, chapterEnd: 0.5 });
    expect(footer()).toContain("Faltam cerca de 5 min no capítulo");
  });

  it("is the same in the table of contents", async () => {
    const backend = sampleBackend(0);
    const stats = await backend.getReadingStats();
    vi.spyOn(backend, "getReadingStats").mockResolvedValue({ ...stats, books: [{ bookId: book.id, secondsLeft: 3600 }] });
    const { ready, move } = show("pt-BR", backend);
    ready([
      { label: "One", href: "one.xhtml", start: 0 },
      { label: "Two", href: "two.xhtml", start: 0.3 },
      { label: "Three", href: "three.xhtml", start: 0.5 },
    ]);
    move({ ...here, progress: 0.4, chapterEnd: 0.5 });
    await vi.waitFor(() => expect(footer()).toContain("Faltam cerca de 10 min no capítulo"));
    openPanel();
    tab("Sumário");
    expect(panel()?.textContent).toContain("50% · Faltam cerca de 10 min");
    expect(panel()?.textContent).toContain("Lido");
  });

  it("says nothing without enough reading or without chapters", async () => {
    const { ready, move } = show();
    ready();
    move({ ...here, chapterEnd: 0.5 });
    await act(async () => {});
    expect(footer()).not.toContain("no capítulo");
    move({ ...here, chapterEnd: null });
    expect(footer()).not.toContain("no capítulo");
  });
});

describe("web links", () => {
  // jsdom has <dialog>, but not showModal().
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
  });

  it("asks, showing the whole address, and only then opens", async () => {
    const backend = sampleBackend(0);
    const open = vi.spyOn(backend, "openExternalLink").mockResolvedValue();
    const { link } = show("pt-BR", backend);
    link("https://Example.com/a b");
    const dialog = screen.getByRole("dialog", { name: "Abrir este link no navegador?" });
    expect(within(dialog).getByText("https://example.com/a%20b")).toBeTruthy();
    fireEvent.click(button("Cancelar"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(open).not.toHaveBeenCalled();

    link("https://example.com/");
    await act(async () => fireEvent.click(button("Abrir")));
    expect(open).toHaveBeenCalledExactlyOnceWith("https://example.com/");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ignores any other kind of link", () => {
    const { link } = show();
    for (const href of ["mailto:a@example.com", "file:///c:/x.exe", "javascript:alert(1)", "two.xhtml"]) {
      link(href);
      expect(screen.queryByRole("dialog")).toBeNull();
    }
  });

  it("says when the browser did not open", async () => {
    const backend = sampleBackend(0);
    vi.spyOn(backend, "openExternalLink").mockRejectedValue({ code: "link_not_opened" });
    const { link } = show("pt-BR", backend);
    link("https://example.com/");
    await act(async () => fireEvent.click(button("Abrir")));
    expect(screen.getByRole("alert").textContent).toBe("Não foi possível abrir o navegador.");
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

describe("the strip of the side panel", () => {
  const tabs = () => screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"));
  const chosen = () => screen.getByRole("tab", { selected: true }).getAttribute("aria-label");
  const focused = () => document.activeElement?.getAttribute("aria-label");

  it("has one place for each thing, and shows only the chosen one", () => {
    show();
    openPanel();
    expect(tabs()).toEqual(["IA", "Sumário", "Destaques e notas", "Caderno", "Marcadores"]);
    for (const name of ["Marcadores", "Caderno", "Destaques e notas", "Sumário", "IA"]) {
      fireEvent.click(screen.getByRole("tab", { name }));
      expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
      expect(screen.getByRole("tabpanel", { name })).toBeTruthy();
    }
  });

  it("is one stop of the keyboard; the arrows go around it and choosing is apart", () => {
    show();
    openPanel();
    expect(screen.getAllByRole("tab").filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
    act(() => screen.getByRole("tab", { name: "Sumário" }).focus());
    const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });
    press("ArrowUp");
    expect([focused(), chosen()]).toEqual(["IA", "Sumário"]);
    press("ArrowUp");
    expect(focused()).toBe("Marcadores");
    press("ArrowDown");
    expect(focused()).toBe("IA");
    press("End");
    expect(focused()).toBe("Marcadores");
    fireEvent.click(document.activeElement as Element);
    expect(chosen()).toBe("Marcadores");
    press("Home");
    expect(focused()).toBe("IA");
  });

  it("closes the panel, which comes back where it was", () => {
    show();
    openPanel();
    fireEvent.click(screen.getByRole("tab", { name: "Marcadores" }));
    fireEvent.click(screen.getByRole("button", { name: "Fechar painel" }));
    expect(panel()).toBeNull();
    openPanel();
    expect(chosen()).toBe("Marcadores");
  });
});

describe("Side panel width", () => {
  const edge = () => screen.getByRole("separator", { name: "Largura do painel lateral" });
  const width = () => panel()?.style.width;

  it("opens at the saved width, and at 360 for the default settings", () => {
    show("pt-BR", sampleBackend(0), book, { ...DEFAULT_READING_SETTINGS, sidePanelWidth: 500 });
    openPanel();
    expect(width()).toBe("500px");
    cleanup();
    show();
    openPanel();
    expect(width()).toBe("360px");
  });

  it("follows the edge while it is dragged and saves the width once, when it is released", async () => {
    const backend = sampleBackend(0);
    const save = vi.spyOn(backend, "setReadingSettings");
    show("pt-BR", backend);
    openPanel();
    fireEvent.pointerDown(edge(), { clientX: 600, button: 0, pointerId: 1 });
    fireEvent.pointerMove(edge(), { clientX: 560, pointerId: 1 });
    fireEvent.pointerMove(edge(), { clientX: 540, pointerId: 1 });
    expect(width()).toBe("420px");
    expect(save).not.toHaveBeenCalled();
    fireEvent.pointerUp(edge(), { pointerId: 1 });
    await vi.waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ ...DEFAULT_READING_SETTINGS, sidePanelWidth: 420 }));
  });

  it("does not save when the width did not change", () => {
    const backend = sampleBackend(0);
    const save = vi.spyOn(backend, "setReadingSettings");
    show("pt-BR", backend);
    openPanel();
    fireEvent.doubleClick(edge());
    expect(save).not.toHaveBeenCalled();
  });

  it("is kept inside what the window allows without changing what was chosen", () => {
    const backend = sampleBackend(0);
    const save = vi.spyOn(backend, "setReadingSettings");
    show("pt-BR", backend, book, { ...DEFAULT_READING_SETTINGS, sidePanelWidth: 900 });
    openPanel();
    // jsdom windows are 1024 wide: 60% is 614.
    expect(width()).toBe("614px");
    expect(edge().getAttribute("aria-valuemax")).toBe("614");
    act(() => {
      window.innerWidth = 700;
      window.dispatchEvent(new Event("resize"));
    });
    expect(width()).toBe("300px");
    expect(save).not.toHaveBeenCalled();
    act(() => {
      window.innerWidth = 1024;
      window.dispatchEvent(new Event("resize"));
    });
    expect(width()).toBe("614px");
  });
});
