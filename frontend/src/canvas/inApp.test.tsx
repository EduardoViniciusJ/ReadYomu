import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { Backend, BookSummary } from "../contracts";
import { sampleAnnotations } from "../dev/sampleAnnotations";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../dev/sampleBackend";
import { sampleCanvas } from "../dev/sampleCanvas";
import { messages } from "../i18n";
import { Reader } from "../reader/Reader";
import type { BookViewControls, BookViewProps } from "../reader/types";
import { BOOK_VIEWS } from "../reader/views";
import { board, fakeLayout, highlight, highlightCard, textCard } from "./fixtures";

// The app loads the board only when it opens; on a busy machine that takes longer than a query waits.
beforeAll(() => import("./Board").then(() => {}));

const controls: BookViewControls = {
  goLeft: vi.fn(),
  goRight: vi.fn(),
  goTo: vi.fn(),
  goToPage: vi.fn(() => true),
  goToPlace: vi.fn(),
  place: vi.fn(() => null),
  savePosition: vi.fn(async () => {}),
  show: vi.fn(),
  clearMark: vi.fn(),
  clearSelection: vi.fn(),
  focus: vi.fn(),
  nextHighlight: vi.fn(() => null),
};
/** Opens at once. */
function View({ onReady }: BookViewProps) {
  useEffect(() => onReady([], controls), [onReady]);
  return <button type="button">o livro</button>;
}
const views = { epub: View, txt: View, pdf: View };

beforeEach(() => {
  fakeLayout();
  vi.clearAllMocks();
  window.innerWidth = 1_400;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const book: BookSummary = {
  id: "sample-0",
  title: "O Farol",
  author: null,
  language: "pt-BR",
  format: "epub",
  status: "reading",
  progress: 0.1,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
};
const place = { segment: 2, offset: 40, cfi: "epubcfi(/6/6!/4/2)" };

const fake = (more: Partial<Backend> = {}): Backend => ({
  ...sampleBackend(3),
  ...sampleAnnotations([highlight("h1")]),
  ...sampleCanvas({ "sample-0": board([highlightCard(1, "h1"), textCard(2)]) }),
  ...more,
});
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const area = () => screen.findByRole("toolbar", { name: "Ferramentas do canvas" });
const panel = () => screen.queryByRole("complementary", { name: "Painel lateral" });

it("tells in the library that a board just closed is not saved yet, until it is", async () => {
  const saveCanvas = vi.fn(async () => {}).mockRejectedValueOnce({ code: "database_error" });
  render(<App backend={fake({ saveCanvas })} />);
  fireEvent.click(await screen.findByRole("button", { name: "Canvas" }));
  fireEvent.click(await within(screen.getByRole("main")).findByRole("button", { name: /cart/ }));
  await area();
  fireEvent.click(button("Texto"));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  fireEvent.click(button("Biblioteca"));
  await act(async () => {});
  expect(screen.getByRole("alert").textContent).toMatch("ainda não foi salvo");
  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(saveCanvas).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("alert")).toBeNull();
  vi.useRealTimers();
});

describe("the board in the reader", () => {
  async function show(backend = fake()) {
    render(
      <Reader backend={backend} book={book} language="pt-BR" t={messages("pt-BR")} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={views} />,
    );
    await act(async () => {});
    fireEvent.click(button("Canvas"));
    await area();
    return backend;
  }

  it("opens beside the book and the panel, and closes with the same button", async () => {
    await show();
    expect(button("Canvas").getAttribute("aria-pressed")).toBe("true");
    expect(panel()).toBeTruthy();
    expect(button("o livro")).toBeTruthy();
    fireEvent.click(button("Canvas"));
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("takes the place of the panel without room for the three; the panel then comes back over it, with the notes", async () => {
    window.innerWidth = 950;
    await show();
    expect(panel()).toBeNull();
    fireEvent.click(button("Painel lateral"));
    expect(screen.getByRole("tab", { name: /Notas/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("toolbar")).toBeTruthy();
  });

  it("covers the book in full, which stays open, and going to a passage uncovers it", async () => {
    await show();
    fireEvent.click(button("Canvas em tela cheia"));
    const covered = screen.getByText("o livro").closest("main");
    expect(covered?.hasAttribute("inert")).toBe(true);
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(controls.goRight).not.toHaveBeenCalled();
    fireEvent.click(button("Capítulo 3 · p. ≈41"));
    expect(controls.goToPlace).toHaveBeenLastCalledWith(place);
    expect(covered?.hasAttribute("inert")).toBe(false);
    fireEvent.click(button("Canvas em tela cheia"));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(covered?.hasAttribute("inert")).toBe(false);
  });

  it("keeps the arrow keys and Ctrl with the wheel for itself", async () => {
    const backend = await show();
    const setReadingSettings = vi.spyOn(backend, "setReadingSettings");
    const card = screen.getByRole("group", { name: "Cartão de texto: Texto 2" });
    fireEvent.keyDown(card, { key: "ArrowRight" });
    fireEvent.wheel(card, { deltaY: -100, ctrlKey: true });
    expect(controls.goRight).not.toHaveBeenCalled();
    expect(setReadingSettings).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    fireEvent.wheel(document.body, { deltaY: -100, ctrlKey: true });
    expect(controls.goRight).toHaveBeenCalledOnce();
    expect(setReadingSettings).toHaveBeenCalledOnce();
  });

  it("offers the notes to the board only while it is open", async () => {
    await show();
    fireEvent.click(screen.getByRole("tab", { name: /Notas/ }));
    fireEvent.click(button("Adicionar ao canvas: Trecho h1"));
    expect(screen.getAllByRole("group", { name: "Destaque: Trecho h1" })).toHaveLength(2);
    fireEvent.click(button("Fechar o canvas"));
    expect(screen.queryByRole("button", { name: /Adicionar ao canvas/ })).toBeNull();
  });

  it("says that it was not saved, also after it closed", async () => {
    const saveCanvas = vi.fn(async () => {}).mockRejectedValue({ code: "database_error" });
    await show(fake({ saveCanvas }));
    fireEvent.click(button("Texto"));
    fireEvent.click(button("Fechar o canvas"));
    expect((await screen.findByRole("alert")).textContent).toBeTruthy();
    // What was not saved is still there.
    fireEvent.click(button("Canvas"));
    await area();
    expect(screen.getByRole("group", { name: "Cartão de texto" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("O canvas não foi salvo.");
    // The board that closes with the test goes on trying: this lets it end.
    saveCanvas.mockResolvedValue(undefined);
  });
});

describe("the board in the library", () => {
  async function show() {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    BOOK_VIEWS.epub = View;
    const backend = fake();
    render(<App backend={backend} />);
    await screen.findByRole("navigation");
    await act(async () => {});
    return backend;
  }
  const original = BOOK_VIEWS.epub;
  afterEach(() => {
    BOOK_VIEWS.epub = original;
  });
  const openList = async () => {
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: "Canvas" }));
    return screen.findByRole("button", { name: /2 cartões/ });
  };

  it("lists the books with a board, opens one and comes back to the list", async () => {
    const backend = await show();
    const openBook = vi.spyOn(backend, "openBook");
    fireEvent.click(await openList());
    await area();
    expect(openBook).not.toHaveBeenCalled();
    fireEvent.click(button("Biblioteca"));
    expect(await screen.findByRole("heading", { level: 1, name: "Canvas" })).toBeTruthy();
  });

  it("opens the book at the passage of a card, only once", async () => {
    await show();
    fireEvent.click(await openList());
    await area();
    fireEvent.click(button("Capítulo 3 · p. ≈41"));
    await screen.findByText("o livro");
    expect(controls.goToPlace).toHaveBeenCalledWith(place);
    // The next book opens where its reading stopped.
    vi.mocked(controls.goToPlace).mockClear();
    fireEvent.click(button("Biblioteca"));
    fireEvent.click(within(await screen.findByRole("region", { name: "Continuar lendo" })).getAllByRole("button")[0] as HTMLElement);
    await screen.findByText("o livro");
    expect(controls.goToPlace).not.toHaveBeenCalled();
  });
});
