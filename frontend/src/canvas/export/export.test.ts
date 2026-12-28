import { describe, expect, it, vi } from "vitest";
import type { Rect } from "../model";
import { fontRules } from "./fonts";
import { linesOf } from "./lines";
import { isReduced, paintBoard, scaleFor } from "./png";
import { arrowHead, boundsOf, contained, curveBounds, type Item, overlap, type Paint, type Scene, shapePath } from "./scene";
import { boardSvg } from "./svg";

const ink: Paint = { hex: "#1a1a1a", alpha: 1 };
const clip = { x: 1, y: 1, w: 198, h: 98, radius: 9 };
const text = (more: Partial<Extract<Item, { kind: "text" }>>): Item => ({ kind: "text", x: 12, y: 24, text: "a", size: 14, weight: "400", family: "Inter, sans-serif", color: ink, clip: null, ...more });
/** One of each thing a board may have. */
const scene: Scene = {
  bounds: { x: -40, y: -40, w: 480, h: 280 },
  background: { hex: "#ffffff", alpha: 1 },
  items: [
    { kind: "path", d: "M200,50 C250,50 250,150 300,150", fill: null, stroke: ink, width: 1.5 },
    { kind: "path", d: arrowHead("M200,50 C250,50 250,150 300,150", 1.5), fill: ink, stroke: ink, width: 1.35 },
    { kind: "box", x: 0.5, y: 0.5, w: 199, h: 99, radius: 9.5, fill: { hex: "#facc15", alpha: 0.3 }, stroke: ink, width: 1 },
    text({ text: '<script>alert("1")</script> & \u0007ação', clip: { ...clip, radius: 0 } }),
    text({ y: 44, text: "Memórias póstumas, ő", family: '"Source Serif 4", Georgia, serif', weight: "700" }),
    { kind: "path", d: shapePath("ellipse", { x: 300, y: 100, w: 100, h: 60 }), fill: null, stroke: ink, width: 1.5 },
    { kind: "picture", id: "p1", x: 1, y: 60, w: 40, h: 30, clip },
    { kind: "picture", id: "gone", x: 1, y: 60, w: 40, h: 30, clip },
    { kind: "path", d: "M0 0Q5 5 9 9Z", fill: { hex: "#facc15", alpha: 0.4 }, stroke: null, width: 0 },
  ],
};
const parts = { fonts: '@font-face{font-family:"Inter";src:url(data:font/woff2;base64,d09GMg==);font-weight:400 700}', pictures: new Map([["p1", "data:image/png;base64,iVBORw0KGgo="]]) };

describe("the SVG", () => {
  // Rust reads the same file in its own tests: what this writes is what Rust takes.
  it("is the one Rust takes", async () => {
    await expect(boardSvg(scene, parts)).toMatchFileSnapshot("./board.svg");
  });

  it("is well written, whatever the book has in it", () => {
    const page = new DOMParser().parseFromString(boardSvg(scene, parts), "image/svg+xml");
    expect(page.querySelector("parsererror")).toBeNull();
    expect(page.querySelector("script")).toBeNull();
    expect(page.querySelector("text")?.textContent).toBe('<script>alert("1")</script> & ação');
    expect(page.querySelectorAll("image")).toHaveLength(1);
    expect(page.querySelectorAll("clipPath")).toHaveLength(2);
  });

  it("carries only the fonts it uses, written as Rust takes them", async () => {
    const rules = async (...items: Item[]) => (await fontRules({ ...scene, items })).match(/font-family:"[^"]+"/g) ?? [];
    expect(await rules()).toEqual([]);
    expect(await rules(text({}))).toEqual(['font-family:"Inter"']);
    expect(await rules(...scene.items)).toEqual(['font-family:"Inter"', 'font-family:"Reading Serif"', 'font-family:"Reading Serif"']);
  });
});

describe("the PNG", () => {
  it("is twice the size, or as big as the browser can draw", () => {
    expect(scaleFor({ w: 1_000, h: 800 })).toBe(2);
    expect(scaleFor({ w: 16_000, h: 100 })).toBe(1);
    const big = scaleFor({ w: 40_000, h: 40_000 });
    expect(isReduced(big)).toBe(true);
    expect((40_000 * big) ** 2).toBeLessThanOrEqual(100_000_001);
  });

  it("draws in order, inside each card, one picture at a time", async () => {
    vi.stubGlobal("Path2D", class { roundRect() {} });
    const calls: string[] = [];
    const known: Record<string, unknown> = {};
    const context = new Proxy(known, {
      get: (_, name: string) => known[name] ?? ((...args: unknown[]) => void calls.push(["fillText", "drawImage", "clip", "restore"].includes(name) ? `${name} ${typeof args[0] === "string" ? args[0].slice(0, 6) : ""}`.trim() : "")),
      set: (_, name: string, value) => ((known[name] = value), true),
    }) as unknown as CanvasRenderingContext2D;
    const close = vi.fn();
    await paintBoard(context, scene, 2, async (id) => (id === "gone" ? null : ({ close } as unknown as ImageBitmap)));
    expect(calls.filter(Boolean)).toEqual(["clip", "fillText <scrip", "restore", "fillText Memóri", "clip", "drawImage", "restore"]);
    expect(close).toHaveBeenCalledOnce();
    expect(known.globalAlpha).toBe(1);
    vi.unstubAllGlobals();
  });
});

describe("the lines", () => {
  /** Letters 10 wide and 20 tall, `each` in a line. */
  const grid = (each: number) => (from: number, to: number): Rect => ({ x: (from % each) * 10, y: Math.floor(from / each) * 20, w: (to - from) * 10, h: 20 });

  it("are the ones of the screen", () => {
    expect(linesOf("abcdefgh", grid(3), { bottom: 999 })).toEqual([
      { text: "abc", x: 0, y: 0, w: 30, h: 20 },
      { text: "def", x: 0, y: 20, w: 30, h: 20 },
      { text: "gh", x: 0, y: 40, w: 20, h: 20 },
    ]);
  });

  it("stop where nothing can be seen", () => {
    const measure = vi.fn(grid(3));
    expect(linesOf("abcdefghi".repeat(100), measure, { bottom: 40 })).toHaveLength(2);
    expect(measure).toHaveBeenCalledTimes(7);
  });

  it("leave out the spaces the screen joined, and never split a letter", () => {
    const measure = (from: number, to: number) => ({ x: from * 10, y: 0, w: from === 2 ? 0 : (to - from) * 10, h: 20 });
    expect(linesOf("a\n b", measure, { bottom: 99 })[0]?.text).toBe("a b");
    expect(linesOf("👩‍👩‍👧é", (from, to) => ({ x: from, y: 0, w: to - from, h: 20 }), { bottom: 99 })[0]?.text).toBe("👩‍👩‍👧é");
  });

  it("end in dots when they are cut", () => {
    expect(linesOf("abcdefgh", grid(99), { bottom: 99, cut: { right: 50, dots: 10 } })[0]?.text).toBe("abcd…");
  });
});

describe("the places", () => {
  it("leave a margin around everything", () => {
    expect(boundsOf([{ x: 0, y: 0, w: 10, h: 10 }, { x: 100.4, y: -5, w: 10, h: 5 }])).toEqual({ x: -40, y: -45, w: 191, h: 95 });
    expect(boundsOf([])).toBeNull();
  });

  it("fit a picture whole in the middle", () => {
    expect(contained({ x: 0, y: 0, w: 100, h: 100 }, 200, 100)).toEqual({ x: 0, y: 25, w: 100, h: 50 });
    expect(overlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 })).toBeNull();
  });

  it("point the head of an arrow where it goes", () => {
    expect(arrowHead("M0,0 C50,0 50,0 100,0", 2)).toBe("M91 -7.2L100 0L91 7.2Z");
    expect(arrowHead("M0,0 C0,50 0,50 0,100", 2)).toBe("M7.2 91L0 100L-7.2 91Z");
    const { y = 0, h = 0 } = curveBounds("M0,0 C0,100 100,100 100,0") ?? {};
    expect([y, h]).toEqual([0, 75]);
  });
});
