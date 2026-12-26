import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { messages } from "../i18n";
import { contrast } from "../reader/epub/pageColors";
import { besideThemeColor, boardPaint, cardPaint, GROUP_SHARE, groupPaint, hexOf, mix, PALETTE, parseHex } from "./paint";

/** Every sixth step of each channel, and the ready-made ones. */
const steps = [0, 51, 102, 119, 153, 204, 255].map((value) => value.toString(16).padStart(2, "0"));
const any = steps.flatMap((red) => steps.flatMap((green) => steps.map((blue) => `#${red}${green}${blue}` as const)));
const papers = [...PALETTE.map(({ color }) => hexOf(color)), ...any];
const value = (paint: object | undefined, name: string) => String((paint as Record<string, string> | undefined)?.[name]);

describe("what the user types as a color", () => {
  it("is read with or without the #, in small letters", () => {
    expect(parseHex("#A0B1C2")).toBe("#a0b1c2");
    expect(parseHex(" a0b1c2 ")).toBe("#a0b1c2");
    for (const bad of ["", "#", "#fff", "#12345g", "#1234567", "red", "#123456; color: red"]) expect(parseHex(bad), bad).toBeNull();
  });
});

describe("the first color of the picker", () => {
  it.each([["#FFFFFF", "#fffffe"], ["#fff", "#fffffe"], ["#121212", "#121211"], ["#000000", "#000001"], ["", "#80807f"]])("is next to the one of the theme: %s", (theme, first) => {
    document.documentElement.style.setProperty("--color-base-200", theme);
    expect(besideThemeColor("--color-base-200")).toBe(first);
    document.documentElement.removeAttribute("style");
  });
});

describe("texts on a color", () => {
  it("read at 4.5:1 or more on every card", () => {
    for (const paper of papers) {
      const paint = cardPaint(paper);
      expect(value(paint, "--paper")).toBe(paper);
      for (const ink of ["--ink", "--text-secondary", "--color-warning"]) expect(contrast(value(paint, ink), paper), `${ink} ${paper}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("read on a group of any color over a board of any color", () => {
    const some = papers.filter((_, index) => index % 7 === 0);
    for (const board of some)
      for (const color of [null, ...some]) {
        const paint = groupPaint(color, board);
        expect(contrast(value(paint, "--text-secondary"), value(paint, "--paper")), `${color} ${board}`).toBeGreaterThanOrEqual(4.5);
      }
  });

  it("read on a group of any color over the board of each theme", () => {
    const css = readFileSync("src/styles.css", "utf8");
    for (const theme of ["readyomu-dark", "readyomu-light"]) {
      const block = css.split('@plugin "daisyui/theme"').find((part) => part.includes(`"${theme}"`)) ?? "";
      const token = (name: string) => new RegExp(`--${name}: (#[0-9A-F]{6});`).exec(block)?.[1] ?? expect.fail(name);
      for (const paper of papers) expect(contrast(token("color-base-content"), mix(paper, token("color-base-200"), GROUP_SHARE)), `${theme} ${paper}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the arrows and what is chosen show on every board", () => {
    for (const board of papers) {
      expect(contrast(value(boardPaint(board), "--xy-edge-stroke"), board), board).toBeGreaterThanOrEqual(4.5);
      expect(contrast(value(boardPaint(board), "--mark"), board), board).toBeGreaterThanOrEqual(4.5);
    }
  });
});

it("leaves what has no color to the theme", () => {
  expect([cardPaint(null), groupPaint(null, undefined), boardPaint(undefined)]).toEqual([undefined, undefined, undefined]);
});

it("offers each color once, each with its name", () => {
  const t = messages("pt-BR");
  expect(new Set(PALETTE.map(({ color }) => hexOf(color))).size).toBe(PALETTE.length);
  expect(new Set(PALETTE.map(({ name }) => t[name])).size).toBe(PALETTE.length);
});
