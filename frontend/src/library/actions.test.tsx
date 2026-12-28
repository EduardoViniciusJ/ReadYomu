// What the user does with the books: import, details, menu, remove and open.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { Backend, BookSummary, DropEvent, ImportProgress } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";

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
  author: "Nell Ashgrove",
  language: "pt-BR",
  format: "pdf",
  status: "reading",
  progress: 0.25,
  lastOpenedAt: 1_700_000_000_000,
  importedAt: 1_600_000_000_000,
  pageCount: 1200,
};

async function show(books: BookSummary[] = [farol], overrides: Partial<Backend> = {}) {
  let onStep: (step: ImportProgress) => void = () => {};
  let onDrop: (event: DropEvent) => void = () => {};
  const backend = {
    ...sampleBackend(0),
    listBooks: vi.fn(async () => books),
    openBook: vi.fn(async () => books[0] as BookSummary),
    removeBook: vi.fn(async () => {}),
    chooseFiles: vi.fn(async () => ["C:\\Livros\\um.epub"]),
    importFiles: vi.fn(async (paths: string[]) => paths.map((_, index) => index + 1)),
    subscribeImports: async (listener: typeof onStep) => {
      onStep = listener;
      return () => {};
    },
    subscribeDrops: async (listener: typeof onDrop) => {
      onDrop = listener;
      return () => {};
    },
    ...overrides,
  };
  await act(async () => {
    render(<App backend={backend} />);
  });
  const step = (ticket: number, status: ImportProgress["status"], code: string | null = null) =>
    act(() => onStep({ ticket, fileName: `${ticket}.epub`, status, bookId: null, code, pending: 0 }));
  return { backend, step, drag: (event: DropEvent) => act(async () => onDrop(event)) };
}

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const panel = () => screen.getByRole("region", { name: "Importação" });
const shelf = () => screen.getByRole("region", { name: "Livros" });
const card = () => within(shelf()).getByRole("button", { name: "O Farol" });

describe("importing", () => {
  it("sends the files chosen in the dialog", async () => {
    const { backend } = await show();
    await click(button("Adicionar livro"));
    expect(backend.importFiles).toHaveBeenCalledExactlyOnceWith(["C:\\Livros\\um.epub"]);
  });

  it("does nothing when the dialog is cancelled", async () => {
    const { backend } = await show([farol], { chooseFiles: async () => [] });
    await click(button("Adicionar livro"));
    expect(backend.importFiles).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Importação" })).toBeNull();
  });

  it("takes dropped files and leaves out the ones that are not books", async () => {
    const { backend, drag } = await show();
    await drag({ type: "over" });
    expect(screen.getByText("Solte para importar")).toBeTruthy();
    await drag({ type: "drop", paths: ["C:\\a.EPUB", "C:\\foto.png", "/home/b.txt"] });
    expect(screen.queryByText("Solte para importar")).toBeNull();
    expect(backend.importFiles).toHaveBeenCalledExactlyOnceWith(["C:\\a.EPUB", "/home/b.txt"]);
    expect(within(panel()).getByText("foto.png")).toBeTruthy();
    expect(within(panel()).getByText(/Formato não suportado/)).toBeTruthy();
  });

  it("hides the drop area when the files leave the window", async () => {
    const { drag } = await show();
    await drag({ type: "over" });
    await drag({ type: "leave" });
    expect(screen.queryByText("Solte para importar")).toBeNull();
  });

  it("shows the step of each file, the duplicate and the reason of a failure", async () => {
    const { step } = await show();
    for (const ticket of [1, 2, 3]) step(ticket, "queued");
    expect(panel().textContent).toContain("0 de 3 concluídos");
    expect(button("Fechar").disabled).toBe(true);
    step(1, "reading");
    expect(within(panel()).getByText("Lendo o arquivo…")).toBeTruthy();
    step(1, "imported");
    step(2, "already_there");
    step(3, "failed", "drm_protected");
    const rows = within(panel()).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows).toEqual([
      "1.epubImportado",
      "2.epubJá está na biblioteca",
      "3.epubO livro tem proteção contra cópia (DRM).",
    ]);
    expect(panel().textContent).toContain("3 de 3 concluídos");
    await click(button("Fechar"));
    expect(screen.queryByRole("region", { name: "Importação" })).toBeNull();
  });

  it("reads the library again when a book arrives, not for a duplicate", async () => {
    const { backend, step } = await show();
    step(1, "already_there");
    await new Promise((done) => setTimeout(done, 300));
    expect(backend.listBooks).toHaveBeenCalledOnce();
    step(2, "imported");
    await waitFor(() => expect(backend.listBooks).toHaveBeenCalledTimes(2));
  });

  it("explains when the whole request is refused", async () => {
    await show([farol], { importFiles: () => Promise.reject({ code: "too_many_files" }) });
    await click(button("Adicionar livro"));
    expect(screen.getByRole("alert").textContent).toContain("São arquivos demais");
  });
});

describe("details and menu", () => {
  const openDetails = async () => {
    fireEvent.contextMenu(card());
    await click(screen.getByRole("menuitem", { name: "Detalhes do livro" }));
  };
  const details = () => screen.getByRole("complementary", { name: "Detalhes do livro" });

  it("shows the details of the chosen book", async () => {
    const { backend } = await show();
    await openDetails();
    expect(backend.openBook).not.toHaveBeenCalled();
    expect(details().textContent).toContain("Nell Ashgrove");
    expect(details().textContent).toContain("1.200 páginas");
    expect(within(details()).getByRole<HTMLButtonElement>("button", { name: "Abrir canvas" }).disabled).toBe(false);
    expect(within(details()).getByRole<HTMLButtonElement>("button", { name: "Exportar notas…" }).disabled).toBe(false);
    await click(within(details()).getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("complementary", { name: "Detalhes do livro" })).toBeNull();
  });

  const checkMenu = () => {
    const items = within(screen.getByRole("menu")).getAllByRole("menuitem");
    const names = items.map((item) => [item.textContent, item.getAttribute("aria-disabled")]);
    expect(names).toEqual([
      ["Abrir", null],
      ["Detalhes do livro", null],
      ["Abrir canvas", null],
      ["Exportar notas…", null],
      ["Adicionar à coleção", null],
      ["Remover…", null],
    ]);
  };

  it("opens the menu with the right click", async () => {
    await show();
    fireEvent.contextMenu(card());
    checkMenu();
  });

  it("opens the same menu with its button, by the keyboard", async () => {
    await show();
    fireEvent.keyDown(button("Ações de O Farol"), { key: "Enter" });
    checkMenu();
  });

  it("exports the notes from the details and from the menu", async () => {
    const exportNotesMarkdown = vi.fn(async () => true);
    await show([farol], { exportNotesMarkdown });
    await openDetails();
    await click(within(details()).getByRole("button", { name: "Exportar notas…" }));
    expect(exportNotesMarkdown).toHaveBeenCalledExactlyOnceWith("b1");
    fireEvent.contextMenu(card());
    await click(screen.getByRole("menuitem", { name: "Exportar notas…" }));
    await waitFor(() => expect(exportNotesMarkdown).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says why the notes were not exported", async () => {
    const exportNotesMarkdown = vi.fn(async () => Promise.reject({ code: "notes_not_saved" }));
    await show([farol], { exportNotesMarkdown });
    await openDetails();
    await click(within(details()).getByRole("button", { name: "Exportar notas…" }));
    expect(screen.getByRole("alert").textContent).toBe("Não foi possível salvar o arquivo. Escolha outra pasta.");
  });

  // The CSP would block it. See Menu and ConfirmDialog.
  it("injects no <style> with the menu or the confirmation open", async () => {
    await show();
    const styles = () => document.querySelectorAll("style").length;
    const before = styles();
    fireEvent.contextMenu(card());
    expect(styles()).toBe(before);
    await click(screen.getByRole("menuitem", { name: "Remover…" }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(styles()).toBe(before);
  });
});

describe("removing", () => {
  async function ask(overrides: Partial<Backend> = {}) {
    const shown = await show([farol], overrides);
    fireEvent.contextMenu(card());
    await click(screen.getByRole("menuitem", { name: "Remover…" }));
    return { ...shown, dialog: within(await screen.findByRole("alertdialog", { name: "Remover este livro?" })) };
  }

  it("warns about the copy and starts on Cancel", async () => {
    const { backend, dialog } = await ask();
    expect(screen.getByRole("alertdialog").textContent).toContain("A cópia que fica na biblioteca será apagada");
    const cancel = dialog.getByRole("button", { name: "Cancelar" });
    await waitFor(() => expect(document.activeElement).toBe(cancel));
    await click(cancel);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(backend.removeBook).not.toHaveBeenCalled();
  });

  it("gives the focus back to the menu button", async () => {
    await show();
    fireEvent.keyDown(button("Ações de O Farol"), { key: "Enter" });
    await click(screen.getByRole("menuitem", { name: "Remover…" }));
    await click(await screen.findByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(document.activeElement).toBe(button("Ações de O Farol")));
  });

  it("keeps the notes unless told otherwise, and reads the library again", async () => {
    const { backend, dialog } = await ask();
    await click(dialog.getByRole("button", { name: "Remover" }));
    expect(backend.removeBook).toHaveBeenCalledExactlyOnceWith("b1", true);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(backend.listBooks).toHaveBeenCalledTimes(2);
  });

  it("deletes the notes too when asked", async () => {
    const { backend, dialog } = await ask();
    await click(dialog.getByRole("checkbox"));
    await click(dialog.getByRole("button", { name: "Remover" }));
    expect(backend.removeBook).toHaveBeenCalledExactlyOnceWith("b1", false);
  });

  it("stays open and says why when it fails", async () => {
    const { dialog } = await ask({ removeBook: () => Promise.reject({ code: "database_error" }) });
    await click(dialog.getByRole("button", { name: "Remover" }));
    expect(dialog.getByRole("alert").textContent).toBe("Não foi possível acessar a sua biblioteca.");
    expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Remover" }).disabled).toBe(false);
  });
});

describe("opening", () => {
  // The bar of the reader; the book itself is tested with the views.
  const inReader = () => screen.findByRole("button", { name: "Biblioteca" });

  it("opens with one click, and only once with a double one", async () => {
    const { backend } = await show();
    await act(async () => {
      fireEvent.click(card());
      fireEvent.click(card());
      fireEvent.doubleClick(card());
    });
    expect(backend.openBook).toHaveBeenCalledExactlyOnceWith("b1");
    expect(await inReader()).toBeTruthy();
  });

  it("opens from Continue reading and comes back to a fresh library", async () => {
    const { backend } = await show();
    const last = screen.getByRole("region", { name: "Continuar lendo" });
    await click(within(last).getByRole("button", { name: /^Continuar: O Farol/ }));
    await click(await inReader());
    expect(shelf()).toBeTruthy();
    expect(backend.listBooks).toHaveBeenCalledTimes(2);
  });

  it("stays in the library when the book cannot be opened", async () => {
    const tries = vi.fn(() => Promise.reject({ code: "not_found" }));
    await show([farol], { openBook: tries });
    await click(card());
    expect(screen.getByRole("alert").textContent).toBe("Este livro não está mais na biblioteca.");
    expect(shelf()).toBeTruthy();
    // A second try is not taken for a double click.
    await click(card());
    expect(tries).toHaveBeenCalledTimes(2);
  });
});
