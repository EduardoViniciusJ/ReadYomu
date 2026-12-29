import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary } from "../contracts";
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

const farol: BookSummary = {
  id: "b1",
  title: "O Farol",
  author: null,
  language: "pt-BR",
  format: "epub",
  status: "unread",
  progress: 0,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
};

const noImports = { files: [], error: null, version: 0, start: () => {}, clear: () => {} };
const t = messages("pt-BR");

function Shown({ backend }: { backend: Backend }) {
  const search = useLibrarySearch(backend);
  return <Library backend={backend} imports={noImports} language="pt-BR" t={t} error={null} goal={null} onGoal={() => {}} settingsPage={(menu) => menu} search={search} onRead={() => {}} />;
}

async function show() {
  const backend = { ...sampleBackend(0), listBooks: async () => [farol] };
  await backend.createCollection("Estudo");
  await act(async () => void render(<Shown backend={backend} />));
}

const click = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const menu = () => screen.getByRole("button", { name: "Menu" });
const sidebar = () => within(document.getElementById("sidebar")!);

describe("the library in a narrow window", () => {
  it("shows the details of a book over the shelf, not below it", async () => {
    await show();
    fireEvent.contextMenu(screen.getAllByTitle("O Farol")[0]!);
    await click(screen.getByRole("menuitem", { name: "Detalhes do livro" }));
    const details = screen.getByRole("complementary", { name: "Detalhes do livro" });
    expect(details.classList.contains("max-md:fixed")).toBe(true);
    expect(details.classList.contains("max-md:right-0")).toBe(true);
  });

  it.each([/^Lendo/, /^Canvas$/, /^Estatísticas$/, /^Configurações$/, /^Estudo/])("closes the menu after choosing %s", async (place) => {
    await show();
    await click(menu());
    expect(menu().getAttribute("aria-expanded")).toBe("true");
    await click(sidebar().getByRole("button", { name: place }));
    expect(menu().getAttribute("aria-expanded")).toBe("false");
  });
});
