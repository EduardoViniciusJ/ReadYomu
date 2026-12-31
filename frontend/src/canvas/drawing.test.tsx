import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary, Canvas } from "../contracts";
import { sampleAnnotations } from "../dev/sampleAnnotations";
import { sampleBackend } from "../dev/sampleBackend";
import { sampleCanvas } from "../dev/sampleCanvas";
import { messages } from "../i18n";
import { CanvasScreen } from "./CanvasScreen";
import { board, fakeLayout, highlight, highlightCard, stroke, textCard } from "./fixtures";
import { MAX_STROKE_POINTS } from "./strokes";

beforeAll(() => import("./Board").then(() => {}));
beforeEach(fakeLayout);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const book: BookSummary = {
  id: "b1",
  title: "O Farol",
  author: null,
  language: "pt-BR",
  format: "pdf",
  status: "reading",
  progress: 0.1,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: 90,
};

async function show(saved: Canvas = board([])) {
  const backend: Backend = { ...sampleBackend(0), ...sampleAnnotations([highlight("h1")], []), ...sampleCanvas({ b1: saved }) };
  const saveCanvas = vi.spyOn(backend, "saveCanvas");
  const onGoTo = vi.fn();
  const open = async () => {
    render(<CanvasScreen backend={backend} book={book} onGoTo={onGoTo} onClose={() => {}} t={messages("pt-BR")} />);
    await screen.findByRole("toolbar");
    await act(async () => {});
  };
  await open();
  return { saveCanvas, onGoTo, open };
}

const button = (name: string) => screen.getByRole("button", { name });
const region = () => screen.getByRole("region", { name: "Canvas" });
const pane = () => document.querySelector(".react-flow__pane") as HTMLElement;
const paths = (tool?: string) => [...document.querySelectorAll<SVGPathElement>(`${tool ? `[data-tool="${tool}"] ` : ""}path[data-stroke]`)];
/** What is still being drawn. */
const live = () => [...document.querySelectorAll(".canvas-drawing path:not([data-stroke])")].map((path) => path.getAttribute("d")).filter(Boolean);

type Pointer = { pointerType?: string; button?: number; buttons?: number; pressure?: number };
const press = (x: number, y: number, more: Pointer = {}, target: Element = pane()) =>
  fireEvent.pointerDown(target, { button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", clientX: x, clientY: y, ...more });
const move = (x: number, y: number, more: Pointer & { pointerId?: number } = {}) => fireEvent.pointerMove(window, { pointerId: 1, pointerType: "mouse", clientX: x, clientY: y, ...more });
const letGo = (x: number, y: number, more: Pointer = {}) => fireEvent.pointerUp(window, { pointerId: 1, pointerType: "mouse", clientX: x, clientY: y, ...more });
const draw = (...points: [number, number][]) => {
  const [first = [0, 0], ...rest] = points;
  press(...first);
  rest.forEach(([x, y]) => move(x, y));
  letGo(...(rest.at(-1) ?? first));
};

describe("drawing", () => {
  it("draws with the pen, saves it, and it is there after opening again", async () => {
    const { saveCanvas, open } = await show();
    fireEvent.click(button("Caneta"));
    press(100, 100);
    move(120, 110);
    move(140, 100);
    // The board is only told at the end.
    expect(live()).toHaveLength(1);
    expect(paths()).toHaveLength(0);
    letGo(140, 100);
    expect(live()).toHaveLength(0);
    expect(paths("pen")).toHaveLength(1);
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalledOnce());
    const changes = saveCanvas.mock.lastCall?.[1];
    expect(changes?.strokes).toEqual([
      { id: expect.any(String), tool: "pen", color: null, size: 4, points: [100, 100, 120, 110, 140, 100], pressures: null, drawnAt: expect.any(Number) },
    ]);
    expect(changes?.nodes).toEqual([]);

    const before = paths()[0]?.getAttribute("d");
    cleanup();
    await open();
    expect(paths()[0]?.getAttribute("d")).toBe(before);
  });

  it("undoes and redoes a stroke at a time", async () => {
    await show();
    fireEvent.click(button("Caneta"));
    draw([0, 0], [50, 0]);
    draw([0, 50], [50, 50]);
    expect(paths()).toHaveLength(2);
    fireEvent.keyDown(region(), { key: "z", ctrlKey: true });
    expect(paths()).toHaveLength(1);
    fireEvent.click(button("Desfazer"));
    expect(paths()).toHaveLength(0);
    fireEvent.click(button("Refazer"));
    fireEvent.click(button("Refazer"));
    expect(paths()).toHaveLength(2);
  });

  it("uses the color and the thickness chosen, each tool its own, and the marker stays under the pen", async () => {
    const { saveCanvas } = await show();
    fireEvent.click(button("Caneta"));
    fireEvent.click(button("Traço grosso"));
    fireEvent.click(button("Cor do traço"));
    fireEvent.click(within(screen.getByRole("group", { name: "Cor do traço" })).getByRole("button", { name: "Vermelho" }));
    draw([0, 0], [50, 0]);
    fireEvent.click(button("Marca-texto"));
    draw([0, 50], [50, 50]);
    fireEvent.click(button("Caneta"));
    expect(button("Traço grosso").getAttribute("aria-pressed")).toBe("true");
    await vi.waitFor(() => expect(saveCanvas.mock.calls.flatMap(([, { strokes = [] }]) => strokes)).toHaveLength(2));
    const saved = saveCanvas.mock.calls.flatMap(([, { strokes = [] }]) => strokes);
    expect(saved).toMatchObject([
      { tool: "pen", color: "#f87171", size: 8 },
      { tool: "marker", color: "#facc15", size: 20 },
    ]);
    expect(paths().map((path) => path.closest("[data-tool]")?.getAttribute("data-tool"))).toEqual(["marker", "pen"]);
    // As it was, for the next test: the tools remember.
    fireEvent.click(button("Traço médio"));
  });

  it("offers a marker no color of the text", async () => {
    await show();
    fireEvent.click(button("Marca-texto"));
    fireEvent.click(button("Cor do traço"));
    expect(screen.queryByRole("button", { name: "Cor do texto do quadro" })).toBeNull();
  });

  it("keeps the pressure of a real pen, and its other end erases", async () => {
    const { saveCanvas } = await show();
    fireEvent.click(button("Caneta"));
    const pen = { pointerType: "pen" };
    press(0, 0, { ...pen, pressure: 0.25 });
    move(50, 0, { ...pen, pressure: 0.75 });
    letGo(60, 0, { ...pen, pressure: 0 });
    await vi.waitFor(() => expect(saveCanvas.mock.lastCall?.[1].strokes).toMatchObject([{ points: [0, 0, 50, 0], pressures: [0.25, 0.75] }]));
    press(25, 0, { ...pen, button: 5, buttons: 32 });
    letGo(25, 0, pen);
    expect(paths()).toHaveLength(0);
  });

  it("leaves a finger and the other buttons to the board", async () => {
    await show();
    fireEvent.click(button("Caneta"));
    for (const other of [{ pointerType: "touch" }, { button: 1, buttons: 4 }, { button: 2, buttons: 2 }]) {
      press(0, 0, other);
      move(50, 0, other);
      letGo(50, 0, other);
    }
    expect(paths()).toHaveLength(0);
  });

  it("ignores another pointer in the middle of a stroke", async () => {
    await show();
    fireEvent.click(button("Caneta"));
    press(0, 0);
    move(500, 500, { pointerId: 2 });
    press(300, 300, { pointerType: "pen" });
    letGo(0, 0);
    expect(paths()).toHaveLength(1);
  });

  it("draws one long stroke in parts, undone together", async () => {
    await show();
    fireEvent.click(button("Caneta"));
    press(0, 0);
    for (let at = 1; at <= MAX_STROKE_POINTS + 10; at++) move(at * 2, 0);
    letGo(MAX_STROKE_POINTS * 2 + 20, 0);
    expect(paths()).toHaveLength(2);
    fireEvent.click(button("Desfazer"));
    expect(paths()).toHaveLength(0);
  });

  it("takes as many strokes as the user draws, and shows only the ones near the view", async () => {
    const { saveCanvas } = await show({ ...board([]), strokes: Array.from({ length: 2_000 }, (_, n) => stroke(n)) });
    fireEvent.click(button("Caneta"));
    draw([0, 0], [50, 0]);
    expect(screen.queryByRole("alert")).toBeNull();
    await vi.waitFor(() => expect(saveCanvas.mock.lastCall?.[1].strokes).toHaveLength(1), { timeout: 5_000 });
    const shown = paths().map(({ dataset }) => dataset.stroke);
    expect(shown).toContain(stroke(1).id);
    expect(shown.length).toBeLessThan(100);
  });
});

describe("the tools", () => {
  it("come with a key, only with the focus on the board, and Escape goes back", async () => {
    await show();
    const chosen = () => within(screen.getByRole("group", { name: "Ferramentas de desenho" })).getByRole("button", { pressed: true }).getAttribute("aria-label");
    expect(chosen()).toBe("Selecionar");
    fireEvent.keyDown(document.body, { key: "p" });
    expect(chosen()).toBe("Selecionar");
    for (const [key, name] of [["p", "Caneta"], ["m", "Marca-texto"], ["e", "Borracha"], ["v", "Selecionar"], ["p", "Caneta"]] as const) {
      fireEvent.keyDown(region(), { key });
      expect(chosen()).toBe(name);
    }
    fireEvent.keyDown(region(), { key: "p", ctrlKey: true });
    // Escape gives up the stroke first, and only then the tool.
    press(0, 0);
    move(50, 0);
    fireEvent.keyDown(region(), { key: "Escape" });
    letGo(50, 0);
    expect(paths()).toHaveLength(0);
    expect(live()).toHaveLength(0);
    expect(chosen()).toBe("Caneta");
    fireEvent.keyDown(region(), { key: "Escape" });
    expect(chosen()).toBe("Selecionar");
  });

  it("do not type a tool while a card is written", async () => {
    await show();
    fireEvent.click(button("Texto"));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Cartão de texto" }), { key: "p" });
    expect(button("Caneta").getAttribute("aria-pressed")).toBe("false");
  });

  it("let go of the selected card, which Delete would remove", async () => {
    await show(board([textCard(1)]));
    const card = within(region()).getByRole("group", { name: "Cartão de texto: Texto 1" });
    fireEvent.keyDown(card, { key: "Enter", code: "Enter" });
    expect(button("Apagar")).toBeTruthy();
    fireEvent.click(button("Caneta"));
    expect(screen.queryByRole("button", { name: "Apagar" })).toBeNull();
    fireEvent.keyDown(region(), { key: "Delete" });
    expect(document.querySelectorAll(".react-flow__node")).toHaveLength(1);
  });

  it("draw nothing with Select, nor over the buttons of the board", async () => {
    await show(board([highlightCard(1, "h1")]));
    draw([0, 0], [50, 0]);
    expect(paths()).toHaveLength(0);
    fireEvent.click(button("Caneta"));
    press(0, 0, {}, button("Mostrar tudo"));
    move(50, 0);
    letGo(50, 0);
    expect(paths()).toHaveLength(0);
  });
});

describe("the eraser", () => {
  const three = { ...board([textCard(1)]), strokes: [stroke(1), stroke(2), stroke(3)] };

  it("takes every stroke it touches, as one step to undo, and leaves the cards", async () => {
    const { saveCanvas } = await show({ ...three, nodes: [] });
    fireEvent.click(button("Borracha"));
    press(50, 60);
    move(50, 150);
    move(50, 220);
    letGo(50, 220);
    expect(paths().map((path) => path.dataset.stroke)).toEqual([stroke(3).id]);
    await vi.waitFor(() => expect(saveCanvas.mock.lastCall?.[1].removedStrokes).toEqual([stroke(1).id, stroke(2).id]));
    fireEvent.click(button("Desfazer"));
    expect(paths().map((path) => path.dataset.stroke)).toEqual([stroke(1).id, stroke(2).id, stroke(3).id]);
    expect(button("Desfazer").hasAttribute("disabled")).toBe(true);
  });

  it("hides what it touches at once, and Escape gives up", async () => {
    await show({ ...three, nodes: [] });
    fireEvent.click(button("Borracha"));
    press(50, 60);
    move(50, 150);
    const seen = () => paths().filter((path) => path.style.display !== "none").map((path) => path.dataset.stroke);
    expect(seen()).toEqual([stroke(2).id, stroke(3).id]);
    fireEvent.keyDown(region(), { key: "Escape" });
    expect(seen()).toHaveLength(3);
    letGo(50, 150);
    expect(seen()).toHaveLength(3);
    expect(button("Desfazer").hasAttribute("disabled")).toBe(true);
  });

  it("is no step to undo when it touches nothing", async () => {
    await show(three);
    fireEvent.click(button("Borracha"));
    draw([700, 500], [750, 500]);
    expect(button("Desfazer").hasAttribute("disabled")).toBe(true);
  });
});

it("invites to an empty board, but not to one with a drawing", async () => {
  await show();
  const invitation = /Arraste um destaque/;
  expect(screen.getByText(invitation)).toBeTruthy();
  cleanup();
  await show({ ...board([]), strokes: [stroke(1)] });
  expect(screen.queryByText(invitation)).toBeNull();
  expect(screen.getByRole("img", { name: "Desenho" })).toBeTruthy();
});
