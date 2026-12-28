// Collections: the sidebar, the filter and the menu of a book.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { Backend } from "../contracts";
import { sampleBackend } from "../dev/sampleBackend";

// jsdom has no layout: pretend the shelf is a 800 x 600 box. It has <dialog>, but cannot open or close one.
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
  vi.restoreAllMocks();
});

/** Three books; "Estudo" has the first one and "Provas" is empty. */
async function show(overrides: Partial<Backend> = {}) {
  const backend = { ...sampleBackend(3), ...overrides };
  const [first, second] = await backend.listBooks();
  if (!first || !second) throw new Error("the sample has books");
  const study = await backend.createCollection("Estudo");
  await backend.createCollection("Provas");
  await backend.setBookInCollection(study.id, first.id, true);
  await act(async () => {
    render(<App backend={backend} />);
  });
  return { backend, first, second, study };
}

const click = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const inSidebar = (name: string) => within(screen.getByRole("navigation")).getByRole("button", { name });
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const shownBooks = () => {
  const shelf = screen.queryByRole("region", { name: "Livros" });
  return shelf ? within(shelf).getAllByRole("listitem").length : 0;
};
const openMenu = (name: string) => act(async () => void fireEvent.keyDown(button(name), { key: "Enter" }));
const choose = (role: string, name: string) => click(screen.getByRole(role, { name }));
const dialog = () => within(screen.getByRole("dialog"));
/** A dialog opens only once the menu closed and gave the focus back, a moment later. */
const dialogAfterMenu = () => screen.findByRole("dialog");
const type = (value: string) => fireEvent.change(dialog().getByRole("textbox"), { target: { value } });

describe("sidebar", () => {
  it("lists the collections with their books and shows only those", async () => {
    await show();
    await click(inSidebar("Estudo 1"));
    expect(heading()).toBe("Estudo");
    expect(inSidebar("Estudo 1").getAttribute("aria-current")).toBe("true");
    expect(inSidebar("Todos os livros 3").getAttribute("aria-current")).toBeNull();
    expect(shownBooks()).toBe(1);
    await click(inSidebar("Todos os livros 3"));
    expect(heading()).toBe("Todos os livros");
    expect(shownBooks()).toBe(3);
  });

  it("says which state is chosen inside a collection, where no shelf says it", async () => {
    const { first } = await show();
    const other = first.status === "finished" ? "Para ler" : "Terminados";
    await click(inSidebar("Estudo 1"));
    await openMenu("Ordem, filtros e exibição");
    await act(async () => void fireEvent.keyDown(screen.getByRole("menuitem", { name: "Estado" }), { key: "Enter" }));
    await choose("menuitemradio", other);
    expect(heading()).toBe("Estudo");
    expect(shownBooks()).toBe(0);
    await click(button(`Remover: ${other}`));
    expect(shownBooks()).toBe(1);
  });

  it("explains an empty collection", async () => {
    await show();
    await click(inSidebar("Provas 0"));
    expect(screen.getByText("Esta coleção está vazia")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Limpar busca e filtros" })).toBeNull();
  });

  it("searches inside the collection and stays there when the filters are cleared", async () => {
    const { second } = await show();
    await click(inSidebar("Estudo 1"));
    await act(async () => void fireEvent.change(screen.getByRole("searchbox"), { target: { value: second.title } }));
    expect(heading()).toBe("Estudo");
    expect(shownBooks()).toBe(0);
    await click(button("Limpar busca e filtros"));
    expect(heading()).toBe("Estudo");
    expect(shownBooks()).toBe(1);
  });

  it("goes back to the books from the statistics", async () => {
    await show();
    await click(inSidebar("Estatísticas"));
    expect(inSidebar("Estudo 1").getAttribute("aria-current")).toBeNull();
    await click(inSidebar("Estudo 1"));
    expect(shownBooks()).toBe(1);
  });

  it("stops counting a removed book", async () => {
    const { first } = await show();
    await openMenu(`Ações de ${first.title}`);
    await choose("menuitem", "Remover…");
    await click(await screen.findByRole("button", { name: "Remover" }));
    expect(inSidebar("Estudo 0")).toBeTruthy();
  });

  it("says why the collections did not load", async () => {
    await show({ listCollections: () => Promise.reject({ code: "database_error" }) });
    expect(screen.getByRole("alert").textContent).toBe("Não foi possível acessar a sua biblioteca.");
    expect(shownBooks()).toBe(3);
  });
});

describe("creating, renaming and deleting", () => {
  it("creates a collection", async () => {
    await show();
    await click(inSidebar("Nova coleção"));
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Criar" }).disabled).toBe(true);
    type("   ");
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: "Criar" }).disabled).toBe(true);
    expect(dialog().getByRole<HTMLInputElement>("textbox").maxLength).toBe(100);
    type("  Contos ");
    await click(dialog().getByRole("button", { name: "Criar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(inSidebar("Contos 0")).toBeTruthy();
  });

  it("creates nothing when cancelled", async () => {
    const { backend } = await show();
    await click(inSidebar("Nova coleção"));
    type("Contos");
    await click(dialog().getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await backend.listCollections()).toHaveLength(2);
  });

  it("keeps what was typed when the name is taken", async () => {
    await show();
    await click(inSidebar("Nova coleção"));
    type("Estudo");
    await click(dialog().getByRole("button", { name: "Criar" }));
    expect(dialog().getByRole("alert").textContent).toBe("Já existe uma coleção com este nome.");
    expect(dialog().getByRole<HTMLInputElement>("textbox").value).toBe("Estudo");
  });

  it("renames the collection on the screen", async () => {
    await show();
    await click(inSidebar("Estudo 1"));
    await openMenu("Ações da coleção Estudo");
    await choose("menuitem", "Renomear…");
    await dialogAfterMenu();
    expect(dialog().getByRole<HTMLInputElement>("textbox").value).toBe("Estudo");
    type("Filosofia");
    await click(dialog().getByRole("button", { name: "Salvar" }));
    expect(heading()).toBe("Filosofia");
    expect(shownBooks()).toBe(1);
  });

  it("asks before deleting, keeps the books and goes back to all of them", async () => {
    const { backend } = await show();
    await click(inSidebar("Estudo 1"));
    fireEvent.contextMenu(inSidebar("Estudo 1"));
    await choose("menuitem", "Apagar…");
    const asked = within(await screen.findByRole("alertdialog", { name: "Apagar esta coleção?" }));
    expect(asked.getByText(/Os livros continuam na biblioteca/)).toBeTruthy();
    expect(await backend.listCollections()).toHaveLength(2);
    await click(asked.getByRole("button", { name: "Apagar" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(heading()).toBe("Todos os livros");
    expect(shownBooks()).toBe(3);
    expect(await backend.listCollections()).toHaveLength(1);
  });
});

describe("the menu of a book", () => {
  async function openCollections(title: string) {
    await openMenu(`Ações de ${title}`);
    await act(async () => void fireEvent.keyDown(screen.getByRole("menuitem", { name: "Adicionar à coleção" }), { key: "Enter" }));
  }
  const check = (name: string) => screen.getByRole("menuitemcheckbox", { name });

  it("puts the book in collections and takes it out, without closing", async () => {
    const { first } = await show();
    await openCollections(first.title);
    expect(check("Estudo").getAttribute("aria-checked")).toBe("true");
    expect(check("Provas").getAttribute("aria-checked")).toBe("false");
    await click(check("Provas"));
    await waitFor(() => expect(check("Provas").getAttribute("aria-checked")).toBe("true"));
    await click(check("Estudo"));
    await waitFor(() => expect(check("Estudo").getAttribute("aria-checked")).toBe("false"));
    const counts = screen.getByRole("navigation", { hidden: true }).textContent;
    expect(counts).toContain("Estudo 0");
    expect(counts).toContain("Provas 1");
  });

  it("creates a collection with the book in it", async () => {
    const { backend, second } = await show();
    await openCollections(second.title);
    await choose("menuitem", "Nova coleção…");
    await dialogAfterMenu();
    type("Contos");
    await click(dialog().getByRole("button", { name: "Criar" }));
    expect(inSidebar("Contos 1")).toBeTruthy();
    expect((await backend.listCollections())[0]).toMatchObject({ name: "Contos", bookIds: [second.id] });
  });

  it("says why a book did not go in", async () => {
    const { backend, first } = await show();
    backend.setBookInCollection = () => Promise.reject({ code: "collection_not_found" });
    await openCollections(first.title);
    await click(check("Provas"));
    expect(screen.getByRole("alert", { hidden: true }).textContent).toBe("Esta coleção não existe mais.");
  });

  // The CSP would block it. See Menu.
  it("injects no <style>", async () => {
    const { first } = await show();
    const styles = () => document.querySelectorAll("style").length;
    const before = styles();
    await openCollections(first.title);
    expect(check("Provas")).toBeTruthy();
    expect(styles()).toBe(before);
  });
});
