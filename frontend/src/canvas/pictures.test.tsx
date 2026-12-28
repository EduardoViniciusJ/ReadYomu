import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary, CanvasNode } from "../contracts";
import { sampleAnnotations } from "../dev/sampleAnnotations";
import { sampleBackend } from "../dev/sampleBackend";
import { sampleCanvas } from "../dev/sampleCanvas";
import { messages } from "../i18n";
import { CanvasScreen } from "./CanvasScreen";
import { board, fakeLayout, highlight, highlightCard, textCard } from "./fixtures";
import { createPictures, typeOf } from "./pictures";

// Pictures and shapes on the board, its map and its export.

beforeAll(() => Promise.all([import("./Board"), import("./export/exportBoard"), import("./export/readBoard")]).then(() => {}));
const revoke = vi.fn();
beforeEach(() => {
  fakeLayout();
  revoke.mockClear();
  let made = 0;
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => `blob:${++made}`, revokeObjectURL: revoke }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const book: BookSummary = {
  id: "b1", title: "O Farol", author: null, language: "pt-BR", format: "pdf", status: "reading", progress: 0.1, lastOpenedAt: null, importedAt: 0, pageCount: 90,
};
async function show(nodes: CanvasNode[] = [], more: Partial<Backend> = {}) {
  const backend: Backend = { ...sampleBackend(0), ...sampleAnnotations([highlight("h1")]), ...sampleCanvas({ b1: board(nodes) }), ...more };
  const saveCanvas = vi.spyOn(backend, "saveCanvas");
  render(<CanvasScreen backend={backend} book={book} onGoTo={() => {}} onClose={() => {}} t={messages("pt-BR")} />);
  await screen.findByRole("toolbar");
  await act(async () => {});
  return { backend, saveCanvas };
}
const button = (name: string) => screen.getByRole("button", { name });
const cards = () => [...document.querySelectorAll(".react-flow__node")].map((node) => node.getAttribute("aria-label"));
const region = () => screen.getByRole("region", { name: "Canvas" });
const choose = (menu: string, item: string) => {
  fireEvent.click(button(menu));
  fireEvent.click(within(screen.getByRole("dialog", { name: menu })).getByRole("button", { name: item }));
};
const image = { type: "image/png", arrayBuffer: async () => new Uint8Array([0x89, 1]).buffer };
const paste = (target: Element, files: unknown[]) => fireEvent.paste(target, { clipboardData: { files } });

describe("shapes", () => {
  it.each([["Retângulo", "rectangle"], ["Elipse", "ellipse"], ["Losango", "diamond"]])("puts a %s on the board, to write in", async (name, shape) => {
    const { saveCanvas } = await show();
    choose("Forma", name);
    expect(cards()).toEqual([name]);
    fireEvent.click(button("Editar texto"));
    fireEvent.change(screen.getByRole("textbox", { name: "Texto da forma" }), { target: { value: "Capitu" } });
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalled());
    expect(saveCanvas.mock.lastCall?.[1].nodes).toEqual([expect.objectContaining({ kind: "shape", shape, body: "Capitu", w: 200 })]);
    expect(cards()).toEqual([`${name}: Capitu`]);
  });

  it("undoes and redoes", async () => {
    await show();
    choose("Forma", "Elipse");
    fireEvent.click(button("Desfazer"));
    expect(cards()).toEqual([]);
    fireEvent.click(button("Refazer"));
    expect(cards()).toEqual(["Elipse"]);
  });
});

describe("pictures", () => {
  it("adds the one the user chose, no bigger than a card", async () => {
    const { saveCanvas } = await show([], { chooseCanvasImage: async () => ({ id: "p1", width: 4_000, height: 2_000 }), readCanvasImage: async () => new ArrayBuffer(4) });
    fireEvent.click(button("Imagem"));
    expect(await screen.findByRole("img", { name: "Imagem" })).toBeTruthy();
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalled());
    expect(saveCanvas.mock.lastCall?.[1].nodes).toEqual([expect.objectContaining({ kind: "image", imageId: "p1", body: "", w: 400, h: 200 })]);
  });

  it("gives a photo taken upright an upright card", async () => {
    // Its bytes say 4000x3000 and "turn it"; the browser shows it turned.
    HTMLImageElement.prototype.decode = async () => {};
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(3_000);
    vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(4_000);
    const photo = { id: "p1", width: 4_000, height: 3_000 };
    const { saveCanvas } = await show([], { chooseCanvasImage: async () => photo, readCanvasImage: async () => new ArrayBuffer(4) });
    fireEvent.click(button("Imagem"));
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalled());
    Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
    expect(saveCanvas.mock.lastCall?.[1].nodes).toEqual([expect.objectContaining({ imageId: "p1", w: 300, h: 400 })]);
  });

  it("does nothing when the user gives up, and says why one was refused", async () => {
    const chooseCanvasImage = vi.fn(async () => null as never).mockRejectedValueOnce({ code: "image_too_large" });
    await show([], { chooseCanvasImage });
    fireEvent.click(button("Imagem"));
    expect((await screen.findByRole("alert")).textContent).toMatch("10 MB");
    fireEvent.click(button("Imagem"));
    await act(async () => {});
    expect(screen.queryByRole("alert")).toBeNull();
    expect(cards()).toEqual([]);
  });

  it("pastes one with the focus on the board, but not in a text", async () => {
    const { backend } = await show([textCard(1)]);
    const add = vi.spyOn(backend, "addCanvasImage");
    paste(region(), [{ type: "text/plain" }]);
    fireEvent.doubleClick(document.querySelector(".react-flow__node") as Element);
    paste(screen.getByRole("textbox", { name: "Cartão de texto" }), [image]);
    expect(add).not.toHaveBeenCalled();
    paste(region(), [image]);
    await vi.waitFor(() => expect(cards()).toEqual(["Cartão de texto: Texto 1", "Imagem"]));
    expect(add).toHaveBeenCalledExactlyOnceWith("b1", new Uint8Array([0x89, 1]));
  });

  it("says when one cannot be opened", async () => {
    await show([textCard(1, { kind: "image", body: "", imageId: "gone" })]);
    expect((await screen.findByText("Não foi possível abrir a imagem.")).getAttribute("role")).toBe("note");
  });
});

describe("the memory of the pictures", () => {
  const bytes = async () => new Uint8Array([0xff, 0xd8]).buffer as ArrayBuffer;

  it("reads each once while a card shows it, and lets the oldest go", async () => {
    const readCanvasImage = vi.fn(bytes);
    const pictures = createPictures({ readCanvasImage }, "b1");
    expect(await pictures.take("a")).toBe(await pictures.take("a"));
    expect(readCanvasImage).toHaveBeenCalledExactlyOnceWith("b1", "a");
    for (let n = 0; n < 31; n++) {
      await pictures.take(`p${n}`);
      pictures.leave(`p${n}`);
    }
    await act(async () => {});
    // "a" is still on two cards.
    expect(revoke).toHaveBeenCalledOnce();
    pictures.forget();
    await act(async () => {});
    expect(revoke).toHaveBeenCalledTimes(32);
  });

  it("tries again one that failed", async () => {
    const readCanvasImage = vi.fn(bytes).mockRejectedValueOnce({ code: "database_error" });
    const pictures = createPictures({ readCanvasImage }, "b1");
    await expect(pictures.take("a")).rejects.toBeTruthy();
    expect(await pictures.take("a")).toMatch("blob:");
  });

  it("knows the kind by the first bytes", () => {
    expect([[0x89], [0xff], [0x52]].map((first) => typeOf(new Uint8Array(first)))).toEqual(["image/png", "image/jpeg", "image/webp"]);
  });
});

describe("the map", () => {
  const fills = () => [...document.querySelectorAll<SVGElement>(".react-flow__minimap-node")].map((node) => node.style.fill || node.getAttribute("fill"));

  it("shows the color of each card, and hides", async () => {
    await show([textCard(1, { color: "#1e2a3b" }), highlightCard(2, "h1")]);
    expect(fills()[0]).toMatch(/#1e2a3b|rgb\(30, 42, 59\)/);
    expect(new Set(fills()).size).toBe(2);
    fireEvent.click(button("Esconder o mapa"));
    expect(document.querySelector(".react-flow__minimap")).toBeNull();
    fireEvent.click(button("Mostrar o mapa"));
    expect(document.querySelector(".react-flow__minimap")).toBeTruthy();
  });
});

describe("exporting", () => {
  it("has nothing to export from an empty board", async () => {
    await show();
    expect(button("Exportar").hasAttribute("disabled")).toBe(true);
  });

  it("sends the SVG of the board, and tells how it went", async () => {
    const exportCanvas = vi.fn(async (_book: string, _bytes: Uint8Array) => true);
    await show([textCard(1), textCard(2, { kind: "shape", shape: "diamond" })], { exportCanvas });
    choose("Exportar", "Desenho SVG");
    expect(screen.getByRole("toolbar").textContent).toBeDefined();
    expect(await screen.findByText("Canvas exportado.")).toBeTruthy();
    const svg = new TextDecoder().decode(exportCanvas.mock.lastCall?.[1]);
    expect(svg).toMatch(/^<svg /);
    expect(svg).toContain('<path d="M700 0L800 50L700 100L600 50Z"');
  });

  it("says when a picture that could not be opened is not in the file", async () => {
    await show([textCard(1), textCard(2, { kind: "image", body: "", imageId: "gone" })]);
    await screen.findByText("Não foi possível abrir a imagem.");
    choose("Exportar", "Desenho SVG");
    expect(await screen.findByText(/^Canvas exportado/)).toHaveProperty("textContent", "Canvas exportado, mas sem as imagens que não puderam ser abertas.");
  });

  it("says nothing when the user gives up, and why it failed", async () => {
    const exportCanvas = vi.fn(async () => false).mockRejectedValueOnce({ code: "canvas_export_too_large" });
    await show([textCard(1)], { exportCanvas });
    choose("Exportar", "Desenho SVG");
    expect((await screen.findByRole("alert")).textContent).toMatch("100 MB");
    choose("Exportar", "Desenho SVG");
    await vi.waitFor(() => expect(exportCanvas).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(screen.queryByText("Preparando o arquivo…")).toBeNull());
    expect(screen.queryByText("Canvas exportado.")).toBeNull();
  });
});
