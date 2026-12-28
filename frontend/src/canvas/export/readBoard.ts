import type { Canvas, CanvasNode } from "../../contracts";
import type { Rect } from "../model";
import { strokeBounds, strokePath } from "../strokes";
import { linesOf } from "./lines";
import { arrowHead, boundsOf, type Clip, contained, curveBounds, isInside, type Item, overlap, type Paint, type Scene, shapePath } from "./scene";

/** Any color of the page as numbers: `color-mix` and the ones of the theme have no other way. */
type ReadColor = (css: string) => Paint | null;

interface Screen {
  toBoard(rect: DOMRect): Rect;
  color: ReadColor;
  /** How far under the top of a line its letters stand. */
  ascent(font: string): number;
}

/** What is on the board now, as it is on the screen. Null for an empty board. */
export function readBoard(frame: HTMLElement, canvas: Canvas): Scene | null {
  const viewport = frame.querySelector<HTMLElement>(".react-flow__viewport");
  if (!viewport) return null;
  // Places are then the ones of the board, whatever the zoom. Nothing is drawn before it is back.
  const { transform } = viewport.style;
  viewport.style.transform = "none";
  try {
    return readAtFullSize(viewport, canvas);
  } finally {
    viewport.style.transform = transform;
  }
}

function readAtFullSize(viewport: HTMLElement, canvas: Canvas): Scene | null {
  const flow = viewport.closest(".react-flow");
  const screen = screenOf(viewport);
  const nodes = new Map(canvas.nodes.map((node) => [node.id, node]));
  const items: Item[] = [];
  const rects: Rect[] = [...canvas.nodes, ...(canvas.strokes ?? []).map(strokeBounds)];
  for (const element of inOrder(viewport)) {
    if (element.matches(".react-flow__edge")) {
      const arrow = readArrow(element, screen);
      items.push(...arrow.items);
      if (arrow.bounds) rects.push(arrow.bounds);
    } else if (element.matches(".canvas-label")) {
      const rect = screen.toBoard(element.getBoundingClientRect());
      rects.push(rect);
      items.push(boxOf(element, rect, screen), ...readTexts(element, { ...rect, radius: 0 }, screen));
    } else {
      const node = nodes.get((element as HTMLElement).dataset.id ?? "");
      if (node) items.push(...readNode(element, node, screen));
    }
  }
  items.push(...readDrawing(viewport, canvas, screen));
  const bounds = boundsOf(rects);
  const background = (flow && screen.color(getComputedStyle(flow).backgroundColor)) ?? { hex: "#ffffff", alpha: 1 };
  return bounds && { bounds, background, items };
}

/** From the back to the front. */
function inOrder(viewport: HTMLElement): Element[] {
  const layer = (element: Element) => {
    const holder = element.matches(".react-flow__edge") ? (element.parentElement ?? element) : element;
    return Number.parseInt(getComputedStyle(holder).zIndex, 10) || 0;
  };
  const all = [...viewport.querySelectorAll(".react-flow__edge, .canvas-label, .react-flow__node")];
  return all
    .map((element) => ({ element, z: layer(element) }))
    .sort((a, b) => a.z - b.z)
    .map(({ element }) => element);
}

function screenOf(viewport: HTMLElement): Screen {
  const origin = viewport.getBoundingClientRect();
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const ascents = new Map<string, number>();
  const colors = new Map<string, Paint | null>();
  const readColor = (css: string): Paint | null => {
    if (!context) return null;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = css;
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data;
    const hex = [red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("");
    return alpha === 0 ? null : { hex: `#${hex}`, alpha: Math.round((alpha / 255) * 100) / 100 };
  };
  const kept = <T>(known: Map<string, T>, key: string, read: (key: string) => T): T => {
    if (!known.has(key)) known.set(key, read(key));
    return known.get(key) as T;
  };
  return {
    toBoard: ({ left, top, width, height }) => ({ x: left - origin.left, y: top - origin.top, w: width, h: height }),
    color: (css) => kept(colors, css, readColor),
    ascent: (font) =>
      kept(ascents, font, () => {
        if (!context) return 0;
        context.font = font;
        return context.measureText("x").fontBoundingBoxAscent;
      }),
  };
}

function readArrow(element: Element, screen: Screen): { items: Item[]; bounds: Rect | null } {
  const path = element.querySelector(".react-flow__edge-path");
  const d = path?.getAttribute("d");
  if (!path || !d) return { items: [], bounds: null };
  const style = getComputedStyle(path);
  const [stroke, width] = [screen.color(style.stroke), Number.parseFloat(style.strokeWidth) || 1];
  const head = arrowHead(d, width);
  return {
    items: [
      { kind: "path", d, fill: null, stroke, width },
      ...(head ? [{ kind: "path" as const, d: head, fill: stroke, stroke, width: width * 0.9 }] : []),
    ],
    bounds: curveBounds(d),
  };
}

/** The box of a card, with its line inside, as CSS draws it. */
function boxOf(element: Element, { x, y, w, h }: Rect, { color }: Screen): Item {
  const style = getComputedStyle(element);
  const width = Number.parseFloat(style.borderTopWidth) || 0;
  const radius = Number.parseFloat(style.borderTopLeftRadius) || 0;
  return {
    kind: "box",
    x: x + width / 2,
    y: y + width / 2,
    w: w - width,
    h: h - width,
    radius: Math.max(0, radius - width / 2),
    fill: color(style.backgroundColor),
    stroke: width > 0 ? color(style.borderTopColor) : null,
    width,
  };
}

function readNode(element: Element, node: CanvasNode, screen: Screen): Item[] {
  const card = element.querySelector(".canvas-card, .canvas-frame, .canvas-shape");
  if (!card) return [];
  if (node.kind === "shape") return [readShape(card, node, screen), ...readTexts(card, { ...plain(node), radius: 0 }, screen)];
  const box = boxOf(card, node, screen);
  const inside = { x: node.x + 1, y: node.y + 1, w: node.w - 2, h: node.h - 2, radius: box.kind === "box" ? Math.max(0, box.radius - 0.5) : 0 };
  const pictures = [...card.querySelectorAll<HTMLImageElement>("img[data-picture]")].flatMap((image): Item[] => {
    if (!image.naturalWidth) return [];
    const rect = contained(screen.toBoard(image.getBoundingClientRect()), image.naturalWidth, image.naturalHeight);
    return [{ kind: "picture", id: image.dataset.picture ?? "", ...rect, clip: inside }];
  });
  return [box, ...pictures, ...readTexts(card, inside, screen)];
}

function readShape(card: Element, node: CanvasNode, screen: Screen): Item {
  const style = getComputedStyle(card.querySelector("svg") ?? card);
  const look = { fill: screen.color(style.fill), stroke: screen.color(style.stroke), width: Number.parseFloat(style.strokeWidth) || 0 };
  const shape = node.shape ?? "rectangle";
  if (shape === "rectangle") return { kind: "box", ...plain(node), radius: 0, ...look };
  return { kind: "path", d: shapePath(shape, node), ...look };
}

const plain = ({ x, y, w, h }: Rect): Rect => ({ x, y, w, h });

/** Every line of text that can be seen inside `clip`. */
function readTexts(root: Element, clip: Clip, screen: Screen): Item[] {
  const items: Item[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const { parentElement: parent } = node;
    // A hint is only for who is writing.
    if (!parent || !node.nodeValue?.trim() || parent.closest("[data-hint]")) continue;
    const seen = seenPart(parent, root, clip, screen);
    const color = screen.color(getComputedStyle(parent).color);
    if (!seen || !color) continue;
    const style = getComputedStyle(parent);
    const size = Number.parseFloat(style.fontSize);
    const { fontWeight: weight, fontFamily: family } = style;
    const letters = node;
    const measure = (from: number, to: number) => {
      range.setStart(letters, from);
      range.setEnd(letters, to);
      const rect = [...range.getClientRects()].at(-1);
      return rect ? screen.toBoard(rect) : null;
    };
    const cut = style.textOverflow === "ellipsis" ? { right: seen.x + seen.w + 0.5, dots: size * 0.9 } : undefined;
    for (const line of linesOf(node.nodeValue, measure, { bottom: seen.y + seen.h, cut })) {
      if (!overlap(line, seen)) continue;
      items.push({
        kind: "text",
        x: line.x,
        y: line.y + screen.ascent(`${weight} ${size}px ${family}`),
        text: line.text,
        size,
        weight,
        family,
        color,
        clip: isInside(line, seen) || cut ? null : { ...seen, radius: 0 },
      });
    }
  }
  return items;
}

/** What the elements around a text let through. */
function seenPart(element: Element, root: Element, clip: Rect, screen: Screen): Rect | null {
  let seen: Rect | null = plain(clip);
  for (let around: Element | null = element; seen && around && around !== root; around = around.parentElement) {
    if (getComputedStyle(around).overflowY !== "visible") seen = overlap(seen, screen.toBoard(around.getBoundingClientRect()));
  }
  return seen;
}

/** The marker is under the pen, whatever the order. */
function readDrawing(viewport: HTMLElement, { strokes = [] }: Canvas, screen: Screen): Item[] {
  const layer = viewport.querySelector(".canvas-drawing");
  const ink = (layer && screen.color(getComputedStyle(layer).fill)) ?? { hex: "#1a1a1a", alpha: 1 };
  const of = (tool: "marker" | "pen", alpha: number) =>
    strokes
      .filter((stroke) => stroke.tool === tool)
      .map((stroke): Item => ({ kind: "path", d: strokePath(stroke), fill: { hex: stroke.color ?? ink.hex, alpha }, stroke: null, width: 0 }));
  return [...of("marker", MARKER_ALPHA), ...of("pen", 1)];
}

/** As in canvas.css. */
const MARKER_ALPHA = 0.4;
