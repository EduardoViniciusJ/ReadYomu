// The statistics inside the app: the sidebar, the goal, the book details and the clock.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../App";
import type { Backend, BookSummary, DropEvent, ReadingStats } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";
import { chooseTool } from "../reader/testTools";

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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const farol: BookSummary = {
  id: "b1",
  title: "O Farol",
  author: null,
  language: "pt-BR",
  format: "pdf",
  status: "reading",
  progress: 0.25,
  lastOpenedAt: 1_700_000_000_000,
  importedAt: 1_600_000_000_000,
  pageCount: null,
};
const stats: ReadingStats = {
  today: 20_802,
  currentStreak: 3,
  longestStreak: 9,
  weekPages: 0,
  days: [],
  books: [{ bookId: "b1", secondsLeft: 4_830 }],
};

async function show(overrides: Partial<Backend> = {}, startBook?: BookSummary) {
  const backend: Backend = {
    ...sampleBackend(0),
    listBooks: async () => [farol],
    getReadingStats: async () => stats,
    recordReading: vi.fn(async () => {}),
    ...overrides,
  };
  await act(async () => {
    render(<App backend={backend} startBook={startBook} />);
  });
  return backend;
}

const click = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const nav = (name: RegExp) => within(screen.getByRole("navigation")).getByRole("button", { name });
const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const openDetails = async () => {
  fireEvent.contextMenu(within(screen.getByRole("region", { name: "Livros" })).getByRole("button", { name: "O Farol" }));
  await click(screen.getByRole("menuitem", { name: "Detalhes do livro" }));
};
const details = () => screen.getByRole("complementary", { name: "Detalhes do livro" });

it("opens from the sidebar and goes back to the shelf", async () => {
  await show();
  await click(nav(/Estatísticas/));
  expect(title()).toBe("Estatísticas");
  expect(nav(/Estatísticas/).getAttribute("aria-current")).toBe("true");
  expect(nav(/Todos/).getAttribute("aria-current")).toBeNull();
  await click(nav(/Todos/));
  expect(title()).toBe("Todos os livros");
  expect(nav(/Estatísticas/).getAttribute("aria-current")).toBeNull();
});

it("a search shows the books", async () => {
  await show();
  await click(nav(/Estatísticas/));
  expect(screen.queryByRole("searchbox")).toBeNull();
  fireEvent.keyDown(window, { key: "f", ctrlKey: true });
  expect(title()).toBe("Todos os livros");
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
});

it("dropped files show the books, where the import is", async () => {
  let onDrop: (event: DropEvent) => void = () => {};
  await show({
    subscribeDrops: async (listener) => {
      onDrop = listener;
      return () => {};
    },
  });
  await click(nav(/Estatísticas/));
  await act(async () => onDrop({ type: "drop", paths: ["C:\\notas.docx"] }));
  expect(title()).toBe("Todos os livros");
  expect(screen.getByRole("region", { name: "Importação" }).textContent).toContain("notas.docx");
});

it("keeps the menu of a narrow window", async () => {
  await show();
  await click(nav(/Estatísticas/));
  await click(screen.getByRole("button", { name: "Menu" }));
  expect(screen.getByRole("button", { name: "Menu" }).getAttribute("aria-expanded")).toBe("true");
});

it("saves the daily goal", async () => {
  await show();
  await click(nav(/Estatísticas/));
  await click(screen.getByRole("checkbox", { name: "Meta diária" }));
  expect(screen.getByText("0 de 15 min")).toBeTruthy();
});

it("warns when the goal is not saved", async () => {
  await show({ setDailyGoal: () => Promise.reject({ code: "preferences_not_saved" }) });
  await click(nav(/Estatísticas/));
  await click(screen.getByRole("checkbox", { name: "Meta diária" }));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(false);
});

it("shows the time left in the details of a book being read", async () => {
  await show();
  await openDetails();
  expect(details().textContent).toContain("Faltam cerca de 1 h 20 min");
});

it("leaves the time left out of a book that is not being read", async () => {
  await show({ listBooks: async () => [{ ...farol, status: "finished", progress: 1 }] });
  await openDetails();
  expect(details().textContent).not.toContain("Faltam");
});

it("keeps the details when the statistics do not load", async () => {
  await show({ getReadingStats: () => Promise.reject({ code: "database_error" }) });
  await openDetails();
  expect(details().textContent).not.toMatch(/Faltam|10 min/);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("counts only while a book is open", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.useFakeTimers();
  const { recordReading } = await show({}, farol);
  await act(() => vi.advanceTimersByTimeAsync(30_000));
  expect(recordReading).toHaveBeenCalledExactlyOnceWith("b1", 30);
  await click(screen.getByRole("button", { name: "Biblioteca" }));
  await act(() => vi.advanceTimersByTimeAsync(120_000));
  expect(recordReading).toHaveBeenCalledOnce();
});

it("keeps counting in full screen", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.useFakeTimers();
  const setFullScreen = vi.fn(async () => {});
  const { recordReading } = await show({ setFullScreen }, farol);
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  await chooseTool("Tela cheia");
  expect(setFullScreen).toHaveBeenCalledExactlyOnceWith(true);
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(recordReading).toHaveBeenCalledExactlyOnceWith("b1", 30);
});
