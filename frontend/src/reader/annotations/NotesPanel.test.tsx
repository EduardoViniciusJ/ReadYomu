import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BookFormat, BookNote, Highlight } from "../../contracts";
import { sampleColorNames } from "../../dev/sampleColorNames";
import { messages } from "../../i18n";
import { ColorNamesProvider } from "./ColorNames";
import { NotesPanel } from "./NotesPanel";

afterEach(cleanup);

const t = messages("pt-BR");
const cfi = (n: number) => `epubcfi(/6/${n}!/4/2,/1:0,/1:5)`;

function highlight(id: string, segment: number, offset: number, more: Partial<Highlight> = {}): Highlight {
  return {
    id,
    segment,
    offset,
    anchor: { cfi: cfi(segment) },
    quote: `Trecho ${id}`,
    prefix: "",
    suffix: "",
    color: "yellow",
    note: null,
    orphan: false,
    source: "user",
    chapter: "Capítulo 1",
    page: 3,
    createdAt: 0,
    updatedAt: 0,
    ...more,
  };
}

function note(id: string, at: { segment: number; offset: number } | null, body: string): BookNote {
  return {
    id,
    segment: at?.segment ?? null,
    offset: at?.offset ?? null,
    anchor: at ? { cfi: cfi(at.segment) } : null,
    body,
    source: "user",
    chapter: at ? "Capítulo 2" : null,
    page: at ? 9 : null,
    createdAt: 0,
    updatedAt: 0,
  };
}

const highlights = [
  highlight("h2", 4, 0, { color: "blue", note: "Por quê?\nPensar." }),
  highlight("h1", 1, 10),
  highlight("h3", 4, 0, { color: "pink", orphan: true, chapter: null, page: null }),
];
const notes = [note("n1", { segment: 4, offset: 0 }, "Solta"), note("n0", null, "Do livro todo")];

function show(format: BookFormat = "epub", shown = { highlights, notes }, onExport = vi.fn(async () => true)) {
  const onGoTo = vi.fn();
  const onUndoAiEdit = vi.fn(async () => "undone" as const);
  render(
    <NotesPanel format={format} highlights={shown.highlights} notes={shown.notes} onGoTo={onGoTo} onExport={onExport} onUndoAiEdit={onUndoAiEdit} t={t} />,
  );
  return { onGoTo, onExport, onUndoAiEdit };
}

const items = () => screen.getAllByRole("listitem").map((item) => item.textContent);
const filter = (name: string) => within(screen.getByRole("group", { name: "Filtrar por cor" })).getByRole("button", { name });

describe("the notes panel", () => {
  it("tells how far across the page of a PDF each one is, for a sheet split in two", () => {
    const parts = [{ page: 2, start: 0, end: 5, rects: [{ x: 0.6, y: 0.1, w: 0.3, h: 0.02 }] }];
    const right = highlight("right", 2, 100, { anchor: { parts } });
    const loose = { ...note("loose", { segment: 3, offset: 200 }, "Metade"), anchor: { page: 3, y: 0.2, x: 0.25 } };
    const old = { ...note("old", { segment: 3, offset: 300 }, "Antiga"), anchor: { page: 3, y: 0.3 } };
    const { onGoTo } = show("pdf", { highlights: [right], notes: [loose, old] });
    for (const text of ["Trecho right", "Metade", "Antiga"]) fireEvent.click(screen.getByText(text));
    expect(onGoTo.mock.calls.map(([place]) => place)).toEqual([
      { segment: 2, offset: 100, cfi: "", x: 750 },
      { segment: 3, offset: 200, cfi: "", x: 250 },
      { segment: 3, offset: 300, cfi: "" },
    ]);
  });

  it("lists everything in the order of the book, with the chapter and the page", () => {
    show();
    expect(items()).toEqual([
      "Do livro todoLivro inteiro",
      "Trecho h1Capítulo 1 · p. ≈3",
      "Trecho h2Por quê?\nPensar.Capítulo 1 · p. ≈3",
      "Trecho h3Trecho não encontrado no livro",
      "SoltaCapítulo 2 · p. ≈9",
    ]);
  });

  it("marks what the AI made", () => {
    const made = { ...note("n1", { segment: 4, offset: 0 }, "Solta"), source: "ai" as const };
    show("epub", { highlights: [highlight("h1", 1, 10), highlight("h2", 2, 0, { source: "ai" })], notes: [made] });
    expect(items()).toEqual(["Trecho h1Capítulo 1 · p. ≈3", "Trecho h2IACapítulo 1 · p. ≈3", "SoltaIACapítulo 2 · p. ≈9"]);
    expect(screen.getAllByTitle("Feito pela IA")).toHaveLength(2);
  });

  it("marks what the AI edited, and undoes it without leaving the page", async () => {
    const aiEdit = { id: 7, changedSince: false, oldText: "antes" };
    const edited = [highlight("h1", 1, 10), highlight("h2", 2, 0, { note: "da IA", aiEdit })];
    const { onGoTo, onUndoAiEdit } = show("epub", {
      highlights: edited,
      notes: [{ ...note("n0", null, "Do livro todo"), aiEdit: { ...aiEdit, id: 8 } }],
    });
    expect(items()).toEqual([
      "Do livro todoEditada pela IALivro inteiroDesfazer",
      "Trecho h1Capítulo 1 · p. ≈3",
      "Trecho h2da IAEditada pela IACapítulo 1 · p. ≈3Desfazer",
    ]);
    const undo = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
    await undo("Desfazer a edição da IA: Trecho h2");
    expect(onUndoAiEdit).toHaveBeenLastCalledWith("highlight", "h2", 7, false);
    await undo("Desfazer a edição da IA: Do livro todo");
    expect(onUndoAiEdit).toHaveBeenLastCalledWith("note", "n0", 8, false);
    expect(onGoTo).not.toHaveBeenCalled();
  });

  it("shows the exact page of a PDF", () => {
    show("pdf", { highlights: [highlight("h1", 2, 0, { chapter: null, page: 3 })], notes: [] });
    expect(items()).toEqual(["Trecho h1p. 3"]);
  });

  it("shows the page the publisher printed, without the sign of an estimate", () => {
    const printed = [highlight("h1", 1, 10, { publisherPage: "49" }), highlight("h2", 4, 0, { publisherPage: "xiv" })];
    show("epub", { highlights: printed, notes: [{ ...note("n1", { segment: 4, offset: 0 }, "Solta"), publisherPage: "50" }] });
    expect(items()).toEqual(["Trecho h1Capítulo 1 · p. 49", "Trecho h2Capítulo 1 · p. xiv", "SoltaCapítulo 2 · p. 50"]);
  });

  it("keeps the estimate on a passage before the first printed page", () => {
    show("epub", { highlights: [highlight("h1", 1, 0, { publisherPage: undefined })], notes: [] });
    expect(items()).toEqual(["Trecho h1Capítulo 1 · p. ≈3"]);
  });

  it("takes the reader to the passage, but a note of the whole book has no place", () => {
    const { onGoTo } = show();
    fireEvent.click(screen.getByRole("button", { name: /Trecho h2/ }));
    expect(onGoTo).toHaveBeenCalledExactlyOnceWith({ segment: 4, offset: 0, cfi: cfi(4) });
    fireEvent.click(screen.getByRole("button", { name: /Solta/ }));
    expect(onGoTo).toHaveBeenLastCalledWith({ segment: 4, offset: 0, cfi: cfi(4) });
    expect(screen.queryByRole("button", { name: /Do livro todo/ })).toBeNull();
  });

  it("filters by color and by having a note", () => {
    show();
    fireEvent.click(filter("Azul"));
    expect(filter("Azul").getAttribute("aria-pressed")).toBe("true");
    expect(filter("Todas").getAttribute("aria-pressed")).toBe("false");
    expect(items()).toEqual(["Trecho h2Por quê?\nPensar.Capítulo 1 · p. ≈3"]);
    // The same color again takes the filter away.
    fireEvent.click(filter("Azul"));
    expect(items()).toHaveLength(5);

    fireEvent.click(screen.getByRole("checkbox", { name: "Só com nota" }));
    expect(items()).toEqual(["Do livro todoLivro inteiro", "Trecho h2Por quê?\nPensar.Capítulo 1 · p. ≈3", "SoltaCapítulo 2 · p. ≈9"]);
    fireEvent.click(filter("Rosa"));
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.getByText("Nada com este filtro.")).toBeTruthy();
  });

  it("says when the book has nothing yet", () => {
    show("epub", { highlights: [], notes: [] });
    expect(screen.getByText(/Nenhum destaque ou nota neste livro/)).toBeTruthy();
  });

  it("exports, and says how it went", async () => {
    const { onExport } = show();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Exportar .md" })));
    expect(onExport).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toBe("Notas exportadas.");
  });

  it("says nothing when the user gives up, and why it failed", async () => {
    const answers = [async () => false, async () => Promise.reject({ code: "notes_not_saved" })];
    show("epub", { highlights, notes }, vi.fn(() => (answers.shift() as () => Promise<boolean>)()));
    const exportButton = screen.getByRole("button", { name: "Exportar .md" });
    await act(async () => void fireEvent.click(exportButton));
    expect(screen.queryByRole("status")).toBeNull();
    await act(async () => void fireEvent.click(exportButton));
    expect(screen.getByRole("alert").textContent).toBe("Não foi possível salvar o arquivo. Escolha outra pasta.");
  });

  it("names a color with the pencil and filters by that name", async () => {
    render(
      <ColorNamesProvider backend={sampleColorNames()}>
        <NotesPanel format="epub" highlights={highlights} notes={notes} onGoTo={vi.fn()} onExport={vi.fn(async () => true)} onUndoAiEdit={vi.fn()} t={t} />
      </ColorNamesProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Dar nome às cores" }));
    const field = within(screen.getByRole("dialog", { name: "Dar nome às cores" })).getByLabelText("Azul");
    fireEvent.change(field, { target: { value: "Definição" } });
    await act(async () => void fireEvent.blur(field));
    const named = within(screen.getByRole("group", { name: "Filtrar por cor", hidden: true })).getByRole("button", { name: "Definição", hidden: true });
    expect(named.textContent).toBe("Definição");
    fireEvent.click(named);
    const list = screen.getAllByRole("listitem", { hidden: true });
    expect(list).toHaveLength(1);
    expect(list[0]?.textContent).toContain("Trecho h2");
  });
});
