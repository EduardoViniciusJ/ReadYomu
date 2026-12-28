// From the library to the disk through the real bridge: only Tauri and pdf.js are fake.
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "./App";
import { bridge } from "./bridge";
import type { BookSummary } from "./contracts";
import { DEFAULT_READING_SETTINGS } from "./dev/sampleBackend";
import { NO_COMFORT } from "./reader/comfort/defaults";
import type { OpenPdf } from "./reader/pdf/engine";
import { PLAIN_VIEW } from "./reader/pdf/pieces";

const FILE = Uint8Array.of(37, 80, 68, 70);
const openPdf = vi.hoisted(() => vi.fn<OpenPdf>());
vi.mock("./reader/pdf/pdfjs", () => ({ openPdf }));

const atlas: BookSummary = {
  id: "b1",
  title: "Atlas",
  author: null,
  language: "pt-BR",
  format: "pdf",
  status: "unread",
  progress: 0,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: 4,
};

/** What Rust keeps, and how it answers each command. */
let saved: Record<string, unknown> | null;
let refuseSave: boolean;
const rust = vi.fn((command: string, args: Record<string, unknown>): unknown => {
  switch (command) {
    case "get_state":
      return { revision: 0, uiLanguage: "pt-BR", uiTheme: "dark", readingSettings: DEFAULT_READING_SETTINGS, comfort: NO_COMFORT };
    case "list_books":
      return [atlas];
    case "open_book":
      return { ...atlas, status: "reading" };
    case "read_book_range": {
      const answer = new Uint8Array(8 + FILE.length);
      new DataView(answer.buffer).setBigUint64(0, BigInt(FILE.length), true);
      answer.set(FILE, 8);
      return answer.buffer;
    }
    case "get_reading_position":
      return saved;
    case "get_pdf_view":
      return PLAIN_VIEW;
    case "list_bookmarks":
    case "list_highlights":
    case "list_notes":
      return [];
    case "save_reading_position":
      if (refuseSave) throw { code: "database_error" };
      saved = args.position as Record<string, unknown>;
  }
});

beforeEach(() => {
  saved = null;
  refuseSave = false;
  rust.mockClear();
  mockWindows("main");
  mockIPC((command, args) => rust(command, args as Record<string, unknown>), { shouldMockEvents: true });
  // jsdom has no layout.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  openPdf.mockImplementation((read) => ({
    promise: read(0, FILE.length).then(() => ({
      pageCount: 4,
      page: async () => ({
        size: { width: 600, height: 800 },
        draw: () => ({ done: Promise.resolve(), cancel: () => {} }),
        links: async () => [],
        release: () => {},
      }),
    })),
    destroy: async () => {},
  }));
});

afterEach(() => {
  cleanup();
  clearMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openFromLibrary() {
  const shelf = await screen.findByRole("region", { name: "Livros" });
  const card = await within(shelf).findByRole("button", { name: "Atlas" });
  await act(async () => void fireEvent.doubleClick(card));
  return screen.findByRole("status", { name: "Progresso" });
}

it("opens a book of the library, saves the whole step and comes back to the same page", async () => {
  render(<App backend={bridge} />);
  expect((await openFromLibrary()).textContent).toContain("Página 1 de 4");
  expect(rust).toHaveBeenCalledWith("open_book", { bookId: "b1" });
  expect(rust).toHaveBeenCalledWith("read_book_range", { bookId: "b1", begin: 0, end: FILE.length });

  fireEvent.keyDown(window, { key: "ArrowRight" });
  // jsdom moves the scroll but never tells.
  fireEvent.scroll(screen.getByLabelText("Páginas do PDF"));
  // Rust refuses a step without `visibleEnd` or `arrivedBy`.
  const step = {
    cfi: "",
    progress: 0.25,
    segment: 1,
    offset: 0,
    // The whole page fits the window; the next one did not start.
    visibleEnd: { segment: 2, offset: 0 },
    arrivedBy: "reading",
  };
  await waitFor(() => expect(saved).toEqual(step));

  fireEvent.click(screen.getByRole("button", { name: "Biblioteca" }));
  expect((await openFromLibrary()).textContent).toContain("Página 2 de 4");
});

it("tells when Rust could not save the position", async () => {
  refuseSave = true;
  render(<App backend={bridge} />);
  await openFromLibrary();
  expect((await screen.findByRole("alert")).textContent).toBe("Não foi possível salvar onde você parou.");
});

it("marks as read only after the position was saved", async () => {
  render(<App backend={bridge} />);
  await openFromLibrary();
  fireEvent.keyDown(window, { key: "ArrowRight" });
  fireEvent.scroll(screen.getByLabelText("Páginas do PDF"));
  const sent = () => rust.mock.calls.map(([command]) => command).filter((command) => /^(save|mark)_/.test(command));

  refuseSave = true;
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Já li até aqui" })));
  expect(sent()).not.toContain("mark_read_until_here");

  refuseSave = false;
  fireEvent.keyDown(window, { key: "ArrowRight" });
  fireEvent.scroll(screen.getByLabelText("Páginas do PDF"));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Já li até aqui" })));
  expect(sent().slice(-2)).toEqual(["save_reading_position", "mark_read_until_here"]);
  expect(rust).toHaveBeenCalledWith("mark_read_until_here", { bookId: "b1" });
});
