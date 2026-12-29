import { describe, expect, it, vi } from "vitest";
import { DEFAULT_READING_SETTINGS } from "../../../dev/sampleBackend";
import { bookStyle } from "../bookStyle";
import { breakLinesAt, FakeHighlight, paint, useFakePage } from "./fakePage";
import { paintLines } from "./index";

useFakePage();

const names = (highlights: Map<string, unknown>) => [...highlights.keys()];

describe("the mode of the colors of the lines", () => {
  it("leaves nothing of the one before when it changes", () => {
    const { highlights, visible } = paint("<p>one</p>", "gradient");
    highlights.set("reading", new FakeHighlight());
    paintLines(visible, "three");
    expect(names(highlights).filter((name) => name.startsWith("line-"))).toEqual(["line-three-0", "line-three-1", "line-three-2"]);
    paintLines(visible, "off");
    expect(names(highlights)).toEqual(["reading"]);
  });

  it("with three colors, goes on from one paragraph to the next", () => {
    const { stepOf } = paint("<p>one</p><p>two</p><p>three</p><p>four</p>", "three");
    expect(["one", "two", "three", "four"].map(stepOf)).toEqual([0, 1, 2, 0]);
  });

  it("with three colors, leaves links and code in their own color and the page as it is", () => {
    const html = '<p>one <a href="x">two</a> <code>three</code> <b>four</b></p>';
    const { stepOf } = paint(html, "three");
    expect(["one", "two", "three", "four"].map(stepOf)).toEqual([0, undefined, undefined, 0]);
    expect(document.body.innerHTML).toBe(html);
  });

  it("puts only its own colors in the style of the book", () => {
    const style = bookStyle({ ...DEFAULT_READING_SETTINGS, lineMode: "three", lineTrio: ["#aa0000", "#005500", "#0000aa"] });
    expect(style.match(/::highlight\(line-.*/g)).toEqual([
      "::highlight(line-three-0) { color: #aa0000; }",
      "::highlight(line-three-1) { color: #005500; }",
      "::highlight(line-three-2) { color: #0000aa; }",
    ]);
  });
});

const steps = (pieces: (readonly [string, number])[]) => pieces.map(([, step]) => step);

describe("the three colors in any book", () => {
  it("split a text without spaces where the line breaks", () => {
    const { piecesOf, stepOf } = paint(`<p>${"吾".repeat(60)}</p><p>猫</p>`, "three");
    expect(piecesOf("p")).toEqual([["吾".repeat(24), 0], ["吾".repeat(24), 1], ["吾".repeat(12), 2]]);
    expect(stepOf("猫")).toBe(0);
  });

  it("split a word that goes on in the next line, and only there", () => {
    const { piecesOf } = paint("<p>one two three four hyphenated words</p>", "three");
    expect(piecesOf("p")).toEqual([["one", 0], ["two", 0], ["three", 0], ["four", 0], ["hyphe", 0], ["nated", 1], ["words", 1]]);
  });

  it("keep the first letter after a hyphen in the color of its own line", () => {
    const { piecesOf } = paint(`<p>${"a".repeat(19)} not\u00adwithstanding all</p>`, "three");
    expect(piecesOf("p")).toEqual([["a".repeat(19), 0], ["not\u00ad", 0], ["withstanding", 1], ["all", 1]]);
  });

  it("never split a sign made of two units", () => {
    const { piecesOf } = paint(`<p>${"a".repeat(23)}😀${"b".repeat(5)}</p>`, "three");
    expect(piecesOf("p").map(([text]) => text).join("")).toBe(`${"a".repeat(23)}😀${"b".repeat(5)}`);
    expect(piecesOf("p").some(([text]) => /^[\udc00-\udfff]|[\ud800-\udbff]$/.test(text))).toBe(false);
  });

  it.each([
    ["from right to left", "direction: rtl"],
    ["from top to bottom", "writing-mode: vertical-rl"],
  ])("keep a line in one color in a text %s", (_name, style) => {
    const { piecesOf } = paint(`<p style="${style}">aaa bbb ccc ddd eee fff ggg hhh</p><p style="${style}">iii</p>`, "three");
    expect(steps(piecesOf("p"))).toEqual([0, 0, 0, 0, 0, 0, 1, 1]);
    expect(steps(piecesOf("p + p"))).toEqual([2]);
  });

  it("keep a line in one color where words of another direction are in it", () => {
    const { visible } = paint("<p>one two three</p>", "three");
    const lefts: Record<string, number> = { one: 0, two: 80, three: 40 };
    Range.prototype.getClientRects = function (this: Range) {
      const left = lefts[this.toString()] ?? 0;
      return [{ left, right: left + 30, top: 0, bottom: 20, width: 30, height: 20 }] as unknown as DOMRectList;
    };
    paintLines(visible, "three");
    const [first] = [...(window as unknown as { CSS: { highlights: Map<string, Set<Range>> } }).CSS.highlights.values()];
    expect([...(first ?? [])].map(String)).toEqual(["one", "two", "three"]);
  });

  it("count every line when tall letters reach over the next one", () => {
    const { piecesOf } = paint(`<p data-tall="34">${"aaaaa ".repeat(8)}</p><p>one</p><p>two</p>`, "three");
    expect(steps(piecesOf("p"))).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    expect(steps(piecesOf("p + p"))).toEqual([2]);
  });

  it("follow the order of the text when a block goes on after another one inside it", () => {
    const { stepOf } = paint("<div>one<p>two</p>three<p>four</p></div><p>five</p>", "three");
    expect(["one", "two", "three", "four", "five"].map(stepOf)).toEqual([0, 1, 2, 0, 1]);
  });

  it("leave a heading alone wherever it is, and do not count it", () => {
    const { stepOf } = paint("<div><h1>Title</h1><p>one</p><h2>Part</h2><p>two</p></div>", "three");
    expect(["Title", "one", "Part", "two"].map(stepOf)).toEqual([undefined, 0, undefined, 1]);
  });
});

describe("turning the page", () => {
  it("does not measure again the words that were already near", () => {
    const { visible, piecesOf } = paint("<p>one two three</p><p>four</p>", "three");
    const before = piecesOf("p + p");
    const measured = vi.spyOn(Range.prototype, "getClientRects");
    paintLines(visible, "three");
    expect(measured).not.toHaveBeenCalled();
    expect(piecesOf("p + p")).toEqual(before);
  });

  it("measures again the text that took another size", () => {
    const { visible, piecesOf } = paint(`<p>${"aaaaa ".repeat(8)}</p>`, "three");
    breakLinesAt(12);
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, right: 400, top: 0, bottom: 160, width: 400, height: 160 } as DOMRect);
    paintLines(visible, "three");
    expect(steps(piecesOf("p"))).toEqual([0, 0, 1, 1, 2, 2, 0, 0]);
  });
});
