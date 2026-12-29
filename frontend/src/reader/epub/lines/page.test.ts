import { describe, expect, it } from "vitest";
import { FakeHighlight, paint, useFakePage } from "./fakePage";
import { clearLines, paintLines } from "./index";

useFakePage();

describe("paintLines", () => {
  it("leaves links and code in their own color", () => {
    const { stepOf } = paint('<p>one <a href="x">two</a> <code>three</code> <b>four</b></p>');
    expect([stepOf("two"), stepOf("three")]).toEqual([undefined, undefined]);
    expect(stepOf("four")).toBeDefined();
  });

  it("colors the next page, but not the whole chapter", () => {
    const { stepOf } = paint('<p>here</p><p data-left="600">next</p><p data-left="5000">far</p>');
    expect([stepOf("here"), stepOf("next")].every((step) => step !== undefined)).toBe(true);
    expect(stepOf("far")).toBeUndefined();
  });

  it("paints a word once, in the block closest to it", () => {
    const { highlights } = paint("<div><blockquote><p>one</p></blockquote></div>");
    expect([...highlights.values()].reduce((sum, { size }) => sum + size, 0)).toBe(1);
  });

  it("stays under the marks of the search and the voice, and goes away", () => {
    const { highlights } = paint("<p>one</p>");
    expect([...highlights.values()].every(({ priority }) => priority < 0)).toBe(true);
    highlights.set("reading", new FakeHighlight());
    clearLines(document);
    expect([...highlights.keys()]).toEqual(["reading"]);
  });

  it("leaves highlighted words in the color of the text, until the highlight goes away", () => {
    const { visible, stepOf } = paint("<p>one two three</p>");
    expect(stepOf("two")).toBeDefined();
    const mark = document.createRange();
    const text = document.querySelector("p")?.firstChild as Text;
    mark.setStart(text, 4);
    mark.setEnd(text, 7);
    paintLines(visible, "three", [mark]);
    expect(stepOf("two")).toBeUndefined();
    expect([stepOf("one"), stepOf("three")].every((step) => step !== undefined)).toBe(true);
    paintLines(visible, "three", []);
    expect(stepOf("two")).toBeDefined();
  });

  it("does nothing in an old web view", () => {
    document.body.innerHTML = "<p>one</p>";
    const visible = document.createRange();
    visible.selectNodeContents(document.body);
    expect(() => paintLines(visible, "three")).not.toThrow();
  });
});
