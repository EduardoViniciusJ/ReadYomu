// Exporting the notes of many books to a folder, from the library and from the settings.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { Backend, FolderExport } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";

// jsdom has no ResizeObserver; it has <dialog>, but cannot open or close one.
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DONE: FolderExport = { written: 2, empty: 0, edited: [], failed: [] };

async function show(answer: () => Promise<FolderExport | null> = async () => DONE) {
  const exportNotesFolder = vi.fn<Backend["exportNotesFolder"]>(answer);
  const backend: Backend = { ...sampleBackend(2), exportNotesFolder };
  const books = await backend.listBooks();
  await act(async () => {
    render(<App backend={backend} />);
  });
  return { exportNotesFolder, books, ids: books.map(({ id }) => id) };
}

const click = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const openDialog = async () => {
  fireEvent.keyDown(screen.getByRole("button", { name: "Ordem, filtros e exibição" }), { key: "Enter" });
  await click(screen.getByRole("menuitem", { name: "Exportar notas…" }));
  await screen.findByRole("dialog");
};
const dialog = () => within(screen.getByRole("dialog"));
const chooseFolder = () => click(dialog().getByRole("button", { name: "Escolher pasta…" }));

describe("export to a folder", () => {
  it("sends every book by default and says what happened", async () => {
    const { exportNotesFolder, ids } = await show(async () => ({ written: 1, empty: 3, edited: ["Meu - notas.md"], failed: ["Outro"] }));
    await openDialog();
    await chooseFolder();
    const [sent] = exportNotesFolder.mock.calls[0] ?? [];
    expect([...(sent ?? [])].sort()).toEqual([...ids].sort());
    const summary = dialog().getByRole("status").textContent;
    for (const part of ["Arquivos gravados: 1", "Livros sem notas: 3", "Meu - notas.md", "Outro"]) {
      expect(summary).toContain(part);
    }
    await click(dialog().getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sends only the chosen books and nothing when none is chosen", async () => {
    const { exportNotesFolder, books } = await show();
    const [first, second] = books;
    if (!first || !second) throw new Error("the sample has books");
    await openDialog();
    const submit = () => dialog().getByRole<HTMLButtonElement>("button", { name: "Escolher pasta…" });
    await click(dialog().getByRole("button", { name: "Desmarcar todos" }));
    expect(submit().disabled).toBe(true);
    await click(dialog().getByRole("button", { name: "Marcar todos" }));
    await click(dialog().getByRole("checkbox", { name: first.title }));
    await chooseFolder();
    expect(exportNotesFolder).toHaveBeenCalledExactlyOnceWith([second.id]);
  });

  it("stays on the choice when the folder dialog is cancelled", async () => {
    await show(async () => null);
    await openDialog();
    await chooseFolder();
    expect(dialog().queryByRole("status")).toBeNull();
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Escolher pasta…" }).disabled).toBe(false);
  });

  it("says why nothing was written", async () => {
    await show(() => Promise.reject({ code: "notes_not_saved" }));
    await openDialog();
    await chooseFolder();
    expect(dialog().getByRole("alert").textContent).toBe("Não foi possível salvar o arquivo. Escolha outra pasta.");
  });

  it("opens from the settings too", async () => {
    await show();
    await click(screen.getByRole("button", { name: "Configurações" }));
    await click(screen.getByRole("button", { name: "Dados" }));
    await click(screen.getByRole("button", { name: "Exportar notas…" }));
    expect(dialog().getAllByRole("checkbox")).toHaveLength(2);
  });
});
