import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary, Canvas, Highlight } from "../contracts";
import { sampleAnnotations } from "../dev/sampleAnnotations";
import { sampleBackend } from "../dev/sampleBackend";
import { sampleCanvas } from "../dev/sampleCanvas";
import { messages } from "../i18n";
import { CanvasScreen } from "./CanvasScreen";
import { board, fakeLayout, highlight, highlightCard, textCard, wholeBookNote } from "./fixtures";

// The app loads the board only when it opens; on a busy machine that takes longer than a query waits.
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

async function show(saved: Canvas, highlights: Highlight[] = [highlight("h1")], more: Partial<Backend> = {}) {
  const backend: Backend = {
    ...sampleBackend(0),
    ...sampleAnnotations(highlights, [wholeBookNote("n1", "Uma nota")]),
    ...sampleCanvas({ b1: saved }),
    ...more,
  };
  const onGoTo = vi.fn();
  render(<CanvasScreen backend={backend} book={book} onGoTo={onGoTo} onClose={() => {}} t={messages("pt-BR")} />);
  await screen.findByRole("toolbar");
  await act(async () => {});
  return { onGoTo, backend };
}

const area = () => within(screen.getByRole("region", { name: "Canvas" }));
const card = (name: string | RegExp) => area().getByRole("group", { name });
const cards = () => [...document.querySelectorAll(".react-flow__node")].map((node) => node.getAttribute("aria-label"));
const arrows = () => document.querySelectorAll(".react-flow__edge").length;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** As with the keyboard: Enter on the card. Ctrl adds to the selection. */
const select = (...names: string[]) => {
  names.forEach((name, index) => {
    if (index > 0) fireEvent.keyDown(window, { key: "Control", code: "ControlLeft", ctrlKey: true });
    fireEvent.keyDown(card(name), { key: "Enter", code: "Enter", ctrlKey: index > 0 });
    fireEvent.keyUp(card(name), { key: "Enter", code: "Enter", ctrlKey: index > 0 });
  });
  fireEvent.keyUp(window, { key: "Control", code: "ControlLeft" });
};
const openColors = (name: string) => {
  fireEvent.click(button(name));
  return within(screen.getByRole("group", { name }));
};
const painted = () => (document.querySelector(".canvas-paint") as HTMLElement).style;
const two = board([textCard(1), textCard(2)]);

describe("cards from the notes panel", () => {
  it("adds one with its button", async () => {
    await show(board([]));
    fireEvent.click(button("Adicionar ao canvas: Trecho h1"));
    fireEvent.click(button("Adicionar ao canvas: Uma nota"));
    expect(cards()).toEqual(["Destaque: Trecho h1", "Nota: Uma nota"]);
    expect(area().getByRole("status").textContent).toBe("Adicionado ao canvas");
    expect(area().getByText("Livro inteiro")).toBeTruthy();
  });

  it("adds one dragged to the board, and does not go to the passage", async () => {
    const { onGoTo } = await show(board([]));
    const entry = screen.getByRole("button", { name: /^Trecho h1/ });
    fireEvent.pointerDown(entry, { button: 0, clientX: 900, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 200 });
    expect(document.querySelector(".card-ghost")?.textContent).toBe("Trecho h1");
    expect(document.documentElement.dataset.dragging).toBe("true");
    fireEvent.pointerUp(window, { clientX: 300, clientY: 200 });
    fireEvent.click(entry);
    expect(cards()).toEqual(["Destaque: Trecho h1"]);
    expect(document.querySelector(".card-ghost")).toBeNull();
    expect(document.documentElement.dataset.dragging).toBeUndefined();
    expect(onGoTo).not.toHaveBeenCalled();
  });

  it("gives up with Escape, and a click without a drag still goes to the passage", async () => {
    const { onGoTo } = await show(board([]));
    const entry = screen.getByRole("button", { name: /^Trecho h1/ });
    fireEvent.pointerDown(entry, { button: 0, clientX: 900, clientY: 50 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 200 });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window, { clientX: 300, clientY: 200 });
    expect(cards()).toEqual([]);
    fireEvent.pointerDown(entry, { button: 0, clientX: 900, clientY: 50 });
    fireEvent.pointerUp(window, { clientX: 901, clientY: 50 });
    fireEvent.click(entry);
    expect(onGoTo).toHaveBeenCalledOnce();
  });
});

describe("going back to the book", () => {
  it("goes with the line of the place or a double click, never with one click", async () => {
    const { onGoTo } = await show(board([highlightCard(1, "h1")]));
    fireEvent.click(card(/Trecho h1/));
    expect(onGoTo).not.toHaveBeenCalled();
    fireEvent.click(area().getByRole("button", { name: "Capítulo 3 · p. 41" }));
    fireEvent.doubleClick(card(/Trecho h1/));
    expect(onGoTo).toHaveBeenCalledTimes(2);
    expect(onGoTo).toHaveBeenLastCalledWith(book, { segment: 2, offset: 40, cfi: "epubcfi(/6/6!/4/2)" });
  });

  it("says when the passage is not in the book anymore", async () => {
    await show(board([highlightCard(1, "h1")]), [highlight("h1", { orphan: true })]);
    expect(area().getByText("Trecho não encontrado no livro")).toBeTruthy();
  });
});

describe("a card of the AI", () => {
  const place = { segment: 2, offset: 40, anchor: { cfi: "epubcfi(/6/6!/4/2)" }, chapter: "Capítulo 3", page: 41 };

  it("says so and leads to its passage", async () => {
    const { onGoTo } = await show(board([textCard(1, { source: "ai", place }), textCard(2)]));
    expect(within(card("Cartão de texto: Texto 1")).getByTitle("Feito pela IA").textContent).toBe("IA");
    expect(within(card("Cartão de texto: Texto 2")).queryByTitle("Feito pela IA")).toBeNull();
    fireEvent.click(area().getByRole("button", { name: "Capítulo 3 · p. 41" }));
    expect(onGoTo).toHaveBeenLastCalledWith(book, { segment: 2, offset: 40, cfi: "epubcfi(/6/6!/4/2)" });
  });

  it("shows the page though the name of the chapter is long", async () => {
    const chapter = "Um nome de capítulo que não cabe na largura de um cartão ".repeat(3).trim();
    await show(board([textCard(1, { source: "ai", place: { ...place, chapter } })]));
    const go = area().getByRole("button", { name: `${chapter} · p. 41` });
    // Only the name is cut: the page has its own place, which never shrinks.
    const cut = go.closest(".truncate") ?? go.querySelector(".truncate");
    expect(cut?.textContent).toBe(chapter);
    expect(within(go).getByText("· p. 41").className).toContain("shrink-0");
    expect(go.parentElement?.className).not.toContain("shrink-0");
  });

  it("is edited like any other", async () => {
    await show(board([textCard(1, { source: "ai", place })]));
    fireEvent.doubleClick(card("Cartão de texto: Texto 1"));
    fireEvent.change(area().getByRole("textbox", { name: "Cartão de texto" }), { target: { value: "Meu" } });
    expect(cards()).toEqual(["Cartão de texto: Meu"]);
  });
});

describe("editing the board", () => {
  it("writes a text card, as one step to undo", async () => {
    await show(board([]));
    fireEvent.click(button("Texto"));
    const field = area().getByRole("textbox", { name: "Cartão de texto" });
    fireEvent.change(field, { target: { value: "O" } });
    fireEvent.change(field, { target: { value: "Oi" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(cards()).toEqual(["Cartão de texto: Oi"]);
    fireEvent.click(button("Desfazer"));
    expect(cards()).toEqual(["Cartão de texto"]);
    fireEvent.click(button("Refazer"));
    expect(cards()).toEqual(["Cartão de texto: Oi"]);
  });

  it("connects two cards, names the arrow, and undoes it", async () => {
    await show(two);
    select("Cartão de texto: Texto 1", "Cartão de texto: Texto 2");
    fireEvent.click(button("Ligar com seta"));
    expect(arrows()).toBe(1);
    fireEvent.doubleClick(document.querySelector(".react-flow__edge") as Element);
    fireEvent.change(area().getByRole("textbox", { name: "Texto da seta" }), { target: { value: "causa" } });
    fireEvent.keyDown(area().getByRole("textbox"), { key: "Enter" });
    expect(area().getByText("causa")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("region", { name: "Canvas" }), { key: "z", ctrlKey: true });
    fireEvent.keyDown(screen.getByRole("region", { name: "Canvas" }), { key: "z", ctrlKey: true });
    expect(arrows()).toBe(0);
    fireEvent.keyDown(screen.getByRole("region", { name: "Canvas" }), { key: "Z", ctrlKey: true, shiftKey: true });
    expect(arrows()).toBe(1);
  });

  it("groups the chosen cards; removing the group leaves them", async () => {
    await show(two);
    select("Cartão de texto: Texto 1", "Cartão de texto: Texto 2");
    fireEvent.click(button("Agrupar"));
    expect(cards()).toEqual(["Grupo", "Cartão de texto: Texto 1", "Cartão de texto: Texto 2"]);
    select("Grupo");
    fireEvent.keyDown(card("Grupo"), { key: "Delete" });
    expect(cards()).toEqual(["Cartão de texto: Texto 1", "Cartão de texto: Texto 2"]);
  });

  it("colors a card, and shows the color of the highlight until then", async () => {
    await show(board([highlightCard(1, "h1")]));
    select("Destaque: Trecho h1");
    const colors = openColors("Cor do cartão");
    expect(colors.getByRole("button", { name: "Verde" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(colors.getByRole("button", { name: "Rosa" }));
    expect(document.querySelector(".canvas-card")?.getAttribute("data-color")).toBe("pink");
    // All of the card, with a text that reads on it.
    expect(painted().getPropertyValue("--paper")).toBe("#f472b6");
    expect(painted().getPropertyValue("--ink")).toBe("#1a1a1a");
  });

  it("takes any color, picked or typed, and a drag in the picker is one step to undo", async () => {
    const { backend } = await show(two);
    const saveCanvas = vi.spyOn(backend, "saveCanvas");
    select("Cartão de texto: Texto 1");
    const colors = openColors("Cor do cartão");
    const picker = colors.getByLabelText("Qualquer cor");
    fireEvent.change(picker, { target: { value: "#102030" } });
    fireEvent.change(picker, { target: { value: "#102040" } });
    expect(painted().getPropertyValue("--paper")).toBe("#102040");
    expect(painted().getPropertyValue("--ink")).toBe("#f4f4f5");
    fireEvent.click(button("Desfazer"));
    expect(document.querySelector(".canvas-paint")).toBeNull();

    const field = colors.getByRole("textbox", { name: "Código da cor (hex)" });
    fireEvent.change(field, { target: { value: "#A0B" } });
    expect(document.querySelector(".canvas-paint")).toBeNull();
    fireEvent.change(field, { target: { value: "A0B1C2" } });
    await vi.waitFor(() => expect(saveCanvas.mock.lastCall?.[1].nodes).toEqual([textCard(1, { color: "#a0b1c2" })]));
  });

  it("undoes each drag in the picker and each typed color by itself", async () => {
    await show(two);
    select("Cartão de texto: Texto 1");
    const colors = openColors("Cor do cartão");
    const picker = colors.getByLabelText("Qualquer cor");
    const field = colors.getByRole("textbox", { name: "Código da cor (hex)" });
    const drag = (...values: string[]) => {
      fireEvent.pointerDown(picker);
      values.forEach((value) => fireEvent.change(picker, { target: { value } }));
    };
    drag("#102030", "#102040");
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: "#a0b1c2" } });
    fireEvent.blur(field);
    drag("#203040", "#203050");
    drag("#304050");
    const undone = ["#203050", "#a0b1c2", "#102040"].map((expected) => {
      fireEvent.click(button("Desfazer"));
      return [painted().getPropertyValue("--paper"), expected];
    });
    for (const [paper, expected] of undone) expect(paper).toBe(expected);
    fireEvent.click(button("Desfazer"));
    expect(document.querySelector(".canvas-paint")).toBeNull();
  });

  it.each(["#ffffff", "#121212"])("takes %s from the picker when there is no color yet, or not the same", async (theme) => {
    document.documentElement.style.setProperty("--background", theme);
    try {
      await show(board([textCard(1), textCard(2, { color: "#102030" })]));
      select("Cartão de texto: Texto 1");
      fireEvent.change(openColors("Cor do cartão").getByLabelText("Qualquer cor"), { target: { value: theme } });
      expect(painted().getPropertyValue("--paper")).toBe(theme);
      fireEvent.click(button("Desfazer"));
      select("Cartão de texto: Texto 1", "Cartão de texto: Texto 2");
      fireEvent.change(screen.getByLabelText("Qualquer cor"), { target: { value: theme } });
      expect([...document.querySelectorAll<HTMLElement>(".canvas-paint")].map(({ style }) => style.getPropertyValue("--paper"))).toEqual([theme, theme]);
    } finally {
      document.documentElement.removeAttribute("style");
    }
  });

  it("keeps the card when Delete is pressed among the colors", async () => {
    await show(two);
    select("Cartão de texto: Texto 1");
    const pink = openColors("Cor do cartão").getByRole("button", { name: "Rosa" });
    fireEvent.keyDown(pink, { key: "Delete" });
    expect(cards()).toHaveLength(2);
  });

  it("colors the board, saves only that, and goes back to the default", async () => {
    const { backend } = await show(two);
    const saveCanvas = vi.spyOn(backend, "saveCanvas");
    const flow = () => (document.querySelector(".react-flow") as HTMLElement).style.getPropertyValue("--xy-background-color");
    const colors = openColors("Cor de fundo do canvas");
    fireEvent.click(colors.getByRole("button", { name: "Azul-escuro" }));
    expect(flow()).toBe("#1e2a3b");
    const nothing = { nodes: [], edges: [], removedNodes: [], removedEdges: [] };
    await vi.waitFor(() => expect(saveCanvas.mock.lastCall?.[1]).toEqual({ ...nothing, background: "#1e2a3b" }));
    fireEvent.click(colors.getByRole("button", { name: "Fundo padrão" }));
    expect(flow()).toBe("");
    await vi.waitFor(() => expect(saveCanvas.mock.lastCall?.[1]).toEqual({ ...nothing, background: null }));
  });

  it("moves with the arrow keys and saves it", async () => {
    const { backend } = await show(two);
    const saveCanvas = vi.spyOn(backend, "saveCanvas");
    select("Cartão de texto: Texto 1");
    fireEvent.keyDown(card("Cartão de texto: Texto 1"), { key: "ArrowRight" });
    fireEvent.keyDown(card("Cartão de texto: Texto 1"), { key: "ArrowRight" });
    await vi.waitFor(() => expect(saveCanvas).toHaveBeenCalledOnce());
    expect(saveCanvas.mock.lastCall?.[1].nodes).toEqual([textCard(1, { x: 310 })]);
    // One step for the whole move.
    fireEvent.click(button("Desfazer"));
    expect(button("Desfazer").hasAttribute("disabled")).toBe(true);
  });

  it("removes only with the focus on the board", async () => {
    await show(two);
    select("Cartão de texto: Texto 1");
    fireEvent.keyDown(document.body, { key: "Backspace" });
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(cards()).toHaveLength(2);
    fireEvent.keyDown(card("Cartão de texto: Texto 1"), { key: "Delete" });
    expect(cards()).toEqual(["Cartão de texto: Texto 2"]);
  });
});

it("asks before opening the site of the library's credit", async () => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true;
  };
  const openExternalLink = vi.fn(async () => {});
  await show(two, [], { openExternalLink });
  fireEvent.click(screen.getByText("React Flow"));
  expect(openExternalLink).not.toHaveBeenCalled();
  expect(screen.getByText("É o site da biblioteca que desenha o canvas.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
  expect(openExternalLink).toHaveBeenCalledOnce();
});

it("says why the board did not open", async () => {
  const backend = { ...sampleBackend(0), getCanvas: () => Promise.reject({ code: "database_error" }) };
  render(<CanvasScreen backend={backend} book={book} onGoTo={() => {}} onClose={() => {}} t={messages("pt-BR")} />);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByRole("toolbar")).toBeNull();
});

describe("a big board", () => {
  const many = board(Array.from({ length: 600 }, (_, n) => textCard(n, { x: (n % 25) * 300, y: Math.floor(n / 25) * 200, color: n % 2 ? "blue" : null })));

  it("never puts on the page the cards that are far from the view, not even as it opens", async () => {
    const added = new Set<string>();
    const watch = new MutationObserver((changes) => {
      const elements = changes.flatMap(({ addedNodes }) => [...addedNodes]).filter((node) => node instanceof Element);
      for (const element of elements) for (const node of [element, ...element.querySelectorAll(".react-flow__node")]) if (node.matches(".react-flow__node")) added.add(node.getAttribute("data-id") ?? "");
    });
    watch.observe(document.body, { childList: true, subtree: true });
    await show(many);
    watch.disconnect();
    expect(added).toContain(textCard(0).id);
    expect(added.size).toBeLessThan(100);
  });

  it("has a map with one drawing for each color, not one for each card", async () => {
    await show(many);
    const drawn = document.querySelectorAll(".react-flow__minimap-node");
    expect(drawn.length).toBeGreaterThan(1);
    expect(drawn.length).toBeLessThan(10);
  });

  it("hides the points to pull arrows from only when they are too small to catch", async () => {
    await show(many);
    const board = document.querySelector(".canvas-board") as HTMLElement;
    const zoom = () => Number(/scale\((.+?)\)/.exec((document.querySelector(".react-flow__viewport") as HTMLElement).style.transform)?.[1]);
    const step = async (name: string, isThere: () => boolean) => {
      for (let i = 0; i < 12 && !isThere(); i++) {
        const before = zoom();
        fireEvent.click(screen.getByRole("button", { name }));
        await vi.waitFor(() => expect(zoom()).not.toBe(before));
      }
    };
    await step("Aumentar o zoom", () => zoom() > 0.3);
    expect(board.dataset.far).toBeUndefined();
    await step("Diminuir o zoom", () => zoom() < 0.3);
    expect(board.dataset.far).toBe("true");
  });

  it("moves with its map, as a small one does", async () => {
    await show(many);
    const viewport = () => (document.querySelector(".react-flow__viewport") as HTMLElement).style.transform;
    const before = viewport();
    const map = document.querySelector(".react-flow__minimap-svg") as SVGElement;
    fireEvent.pointerMove(map, { clientX: 60, clientY: 60 });
    expect(viewport()).toBe(before);
    fireEvent.pointerDown(map, { button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerMove(map, { clientX: 60, clientY: 60 });
    await vi.waitFor(() => expect(viewport()).not.toBe(before));
    const after = viewport();
    fireEvent.pointerUp(map);
    fireEvent.pointerMove(map, { clientX: 90, clientY: 90 });
    await act(async () => {});
    expect(viewport()).toBe(after);
  });
});
