import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookFormat, BookSummary, CanvasNode } from "../contracts";
import { sampleAnnotations } from "../dev/sampleAnnotations";
import { DEFAULT_READING_SETTINGS, sampleBackend } from "../dev/sampleBackend";
import { sampleCanvas } from "../dev/sampleCanvas";
import { messages } from "../i18n";
import { Reader } from "../reader/Reader";
import type { BookViewControls, BookViewProps } from "../reader/types";
import { chooseTool } from "../reader/testTools";
import { CanvasScreen } from "./CanvasScreen";
import { board, fakeLayout, textCard } from "./fixtures";

// From the book to the board: a passage and the page on screen.

beforeAll(() => import("./Board").then(() => {}));
beforeEach(() => {
  fakeLayout();
  window.innerWidth = 1_400;
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:picture", revokeObjectURL: () => {} }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const place = { segment: 2, offset: 40, cfi: "epubcfi(/6/6!/4/2)", quote: "" };
const book = (format: BookFormat): BookSummary => ({
  id: "b1", title: "O Farol", author: null, language: "pt-BR", format, status: "reading", progress: 0.1, lastOpenedAt: null, importedAt: 0, pageCount: null,
});
const passage = {
  place: { segment: 2, offset: 40, anchor: { cfi: "epubcfi(/6/6!/4/2)" }, quote: "olhos de ressaca", prefix: "", suffix: "" },
  text: "olhos de ressaca",
  rect: new DOMRect(10, 10, 5, 5),
};

async function open(format: BookFormat, more: Partial<BookViewControls> = {}, backendMore: Partial<Backend> = {}, saved: CanvasNode[] = []) {
  const controls: BookViewControls = {
    goLeft: vi.fn(), goRight: vi.fn(), goTo: vi.fn(), goToPage: () => true, goToPlace: vi.fn(), place: () => place, savePosition: async () => {},
    show: vi.fn(), clearMark: vi.fn(), clearSelection: vi.fn(), focus: vi.fn(), nextHighlight: () => null, ...more,
  };
  function View({ onReady, onSelection, onLocation }: BookViewProps) {
    useEffect(() => {
      onReady([], controls);
      const at = { segment: 2, offset: 40 };
      onLocation({ progress: 0.1, chapter: "Capítulo 3", tocHref: null, page: { current: "41", last: "90", approximate: true }, visible: { start: at, end: at } });
    }, [onReady, onLocation]);
    return <button type="button" onClick={() => onSelection(passage)}>o livro</button>;
  }
  const backend: Backend = { ...sampleBackend(0), ...sampleAnnotations(), ...sampleCanvas({ b1: board(saved) }), ...backendMore };
  const saveCanvas = vi.spyOn(backend, "saveCanvas");
  render(<Reader backend={backend} book={book(format)} language="pt-BR" t={messages("pt-BR")} settings={DEFAULT_READING_SETTINGS} onClose={() => {}} views={{ epub: View, txt: View, pdf: View }} />);
  await act(async () => {});
  return { backend, controls, saveCanvas };
}
const button = (name: string) => screen.getByRole("button", { name });
const cards = () => [...document.querySelectorAll(".react-flow__node")].map((node) => node.getAttribute("aria-label"));
const openBoard = async () => {
  await chooseTool("Canvas do livro");
  await screen.findByRole("button", { name: "Página atual" });
};
/** The board only takes something once it knows where it is. */
const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

describe("a passage", () => {
  const select = () => fireEvent.click(button("o livro"));
  const pull = () => within(screen.getByRole("dialog", { name: "Ações do trecho selecionado" })).getByRole("button", { name: "Adicionar ao canvas" });

  it("becomes a highlight and a card, opening the board when it is closed", async () => {
    const { backend, saveCanvas } = await open("epub", {}, {}, [textCard(1)]);
    select();
    fireEvent.click(pull());
    await screen.findByRole("toolbar", { name: "Ferramentas do canvas" });
    await vi.waitFor(() => expect(cards()).toEqual(["Cartão de texto: Texto 1", "Destaque: olhos de ressaca"]));
    const [made] = await backend.listHighlights("b1");
    expect(made).toMatchObject({ quote: "olhos de ressaca", color: "yellow", note: null });
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalledOnce());
    expect(saveCanvas.mock.lastCall?.[1].nodes).toEqual([expect.objectContaining({ kind: "highlight", highlightId: made?.id })]);
  });

  it("goes to the place it is dropped at, and only once", async () => {
    const { saveCanvas } = await open("epub");
    await openBoard();
    await settled();
    select();
    const entry = pull();
    fireEvent.pointerDown(entry, { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 500, clientY: 300 });
    fireEvent.pointerUp(window, { clientX: 500, clientY: 300 });
    fireEvent.click(entry);
    await vi.waitFor(() => expect(cards()).toHaveLength(1));
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalled());
    const [card] = saveCanvas.mock.lastCall?.[1].nodes ?? [];
    expect([(card?.x ?? 0) + (card?.w ?? 0) / 2, (card?.y ?? 0) + (card?.h ?? 0) / 2]).toEqual([500, 300]);
  });

  it("puts nothing on the board when the highlight is not saved", async () => {
    await open("epub", {}, { createHighlight: () => Promise.reject({ code: "database_error" }) });
    select();
    fireEvent.click(pull());
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("toolbar", { name: "Ferramentas do canvas" })).toBeNull();
  });
});

describe("the page", () => {
  it.each(["epub", "txt"] as const)("of a %s is the text on the screen, and goes back to its place", async (format) => {
    const { controls, saveCanvas } = await open(format, { pageText: () => "Uma noite destas\nvindo da cidade" });
    await openBoard();
    await settled();
    fireEvent.click(button("Página atual"));
    await vi.waitFor(() => expect(cards()).toHaveLength(1));
    expect(cards()[0]).toMatch(/^Página: Uma noite destas/);
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalledOnce());
    const [card] = saveCanvas.mock.lastCall?.[1].nodes ?? [];
    expect(card).toMatchObject({ kind: "page", body: "Uma noite destas\nvindo da cidade", place: { segment: 2, offset: 40, anchor: { cfi: place.cfi } } });
    expect(card).not.toHaveProperty("imageId");
    fireEvent.click(button("Capítulo 3 · p. ≈41"));
    expect(controls.goToPlace).toHaveBeenCalledWith({ segment: 2, offset: 40, cfi: place.cfi });
  });

  it("of a PDF is a photo", async () => {
    const addCanvasImage = vi.fn(async () => ({ id: "photo", width: 1_200, height: 1_800 }));
    const { saveCanvas } = await open("pdf", { pagePhoto: async () => new Uint8Array([1, 2]) }, { addCanvasImage, readCanvasImage: async () => new ArrayBuffer(4) });
    await openBoard();
    await settled();
    fireEvent.click(button("Página atual"));
    const photo = await screen.findByRole("img", { name: "Página" });
    expect(photo.getAttribute("src")).toBe("blob:picture");
    expect(addCanvasImage).toHaveBeenCalledWith("b1", new Uint8Array([1, 2]));
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalledOnce());
    expect(saveCanvas.mock.lastCall?.[1].nodes).toEqual([
      expect.objectContaining({ kind: "page", body: "", imageId: "photo", place: expect.objectContaining({ segment: 2, anchor: { page: 2, y: 0.04 } }) }),
    ]);
    expect(button("Capítulo 3 · p. 3")).toBeTruthy();
    fireEvent.click(button("Desfazer"));
    expect(cards()).toEqual([]);
    fireEvent.click(button("Refazer"));
    expect(await screen.findByRole("img", { name: "Página" })).toBeTruthy();
  });

  it("says why it did not come", async () => {
    await open("pdf", { pagePhoto: async () => new Uint8Array([1]) }, { addCanvasImage: () => Promise.reject({ code: "canvas_images_full" }) });
    await openBoard();
    fireEvent.click(button("Página atual"));
    expect((await screen.findByRole("alert")).textContent).toMatch("200 imagens");
    expect(cards()).toEqual([]);
    expect(button("Página atual").hasAttribute("disabled")).toBe(false);
  });

  it("goes back to its place from the library, with the book closed", async () => {
    const page = textCard(1, { kind: "page", body: "Uma noite", place: { segment: 2, offset: 40, anchor: { cfi: place.cfi }, chapter: "Capítulo 3", page: 41 } });
    const backend: Backend = { ...sampleBackend(0), ...sampleCanvas({ b1: board([page]) }) };
    const onGoTo = vi.fn();
    render(<CanvasScreen backend={backend} book={book("epub")} onGoTo={onGoTo} onClose={() => {}} t={messages("pt-BR")} />);
    fireEvent.click(await screen.findByRole("button", { name: "Capítulo 3 · p. ≈41" }));
    expect(onGoTo).toHaveBeenCalledWith(expect.objectContaining({ id: "b1" }), { segment: 2, offset: 40, cfi: place.cfi });
    expect(screen.queryByRole("button", { name: "Página atual" })).toBeNull();
  });
});
