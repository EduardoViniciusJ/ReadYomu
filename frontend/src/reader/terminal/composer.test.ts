import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vitest";
import { hasEcho, isFree, QUIET_MS, readComposer } from "./composer";

const BORDER = "─".repeat(60);
const DIM = "\x1b[2m";
const PLAIN = "\x1b[0m";

/** A real terminal with these lines, and the cursor at a line and column from 0. */
async function screen(lines: string[], line: number, column: number, paste = true, cols = 60) {
  const term = new Terminal({ cols, rows: 20, allowProposedApi: true });
  const text = `${paste ? "\x1b[?2004h" : ""}${lines.join("\r\n")}\x1b[${line + 1};${column + 1}H`;
  await new Promise<void>((done) => term.write(text, done));
  return term;
}
const input = (text: string, column = 2, paste = true) => screen(["● Hi", BORDER, `❯\u00a0${text}`, BORDER], 2, column, paste);
const free = async (term: Promise<Terminal>, quiet = QUIET_MS) => isFree(readComposer(await term), quiet);

describe("the input of the program", () => {
  it("is free when it is empty and the screen is at rest", async () => {
    expect(await free(input(""))).toBe(true);
  });

  it("is free with the hint of the program in it, which is dim", async () => {
    expect(await free(input(`${DIM}Try "fix typecheck errors"${PLAIN}`))).toBe(true);
  });

  it("is not free while the screen moves", async () => {
    expect(await free(input(""), QUIET_MS - 1)).toBe(false);
  });

  it("is not free with a text of the user, wherever the cursor is", async () => {
    expect(await free(input("half a question", 17))).toBe(false);
    expect(await free(input("half a question", 2))).toBe(false);
    // A draft of two lines, with the cursor on the empty one.
    expect(await free(screen([BORDER, "❯ ", "  second line", BORDER], 1, 2))).toBe(false);
  });

  it("is not there when the program asks something", async () => {
    const permission = [BORDER, " Do you want to proceed?", " ❯ 1. Yes", "   2. No", BORDER];
    expect(readComposer(await screen(permission, 2, 1))).toBeNull();
    expect(readComposer(await screen(permission, 4, 0))).toBeNull();
    const choice = [BORDER, "❯ 1. Red", "  2. Blue", BORDER];
    expect(await free(screen(choice, 1, 2))).toBe(false);
  });

  it("is not there in the shell or in another program", async () => {
    expect(readComposer(await screen(["ReadYomu › "], 0, 11))).toBeNull();
    expect(readComposer(await screen([BORDER, "› ", BORDER], 1, 2))).toBeNull();
    expect(readComposer(await screen(["❯ "], 0, 2))).toBeNull();
  });

  it("is not there when the program would take a paste as keys", async () => {
    expect(readComposer(await input("", 2, false))).toBeNull();
  });

  it("gives what was typed, to check it before Enter", async () => {
    expect(readComposer(await input("/a_request", 12))).toEqual({ text: "/a_request", cursor: 10 });
  });
});

/** As Claude Code 2.1.358 shows it: four columns less than the screen, and the other lines two to the right. */
describe("the request pasted on a narrow screen", () => {
  const REQUEST = "/mcp__readyomu__explain_selection";
  /** The input with these lines, and the cursor after the last one. */
  const pasted = (lines: string[], cols: number, cursor?: [number, number]) => {
    const border = "─".repeat(cols);
    const rows = lines.map((line, at) => `${at === 0 ? "❯ " : "  "}${line}`);
    const [row, column] = cursor ?? [lines.length, 2 + (lines.at(-1)?.length ?? 0)];
    return screen(["● Hi", border, ...rows, border, "", "  ⏸ manual mode on"].slice(0), row + 1, column, true, cols);
  };

  it.each([
    [40, ["/mcp__readyomu__explain_selection"]],
    [36, ["/mcp__readyomu__explain_selectio", "n"]],
    [34, ["/mcp__readyomu__explain_select", "ion"]],
    [27, ["/mcp__readyomu__explain", "_selection"]],
    [24, ["/mcp__readyomu__expl", "ain_selection"]],
    [18, ["/mcp__readyomu", "__explain_sele", "ction"]],
  ])("is read in all its lines (%i columns)", async (cols, lines) => {
    expect(hasEcho(await pasted(lines, cols), REQUEST)).toBe(true);
  });

  it("is not the request with anything else in the input", async () => {
    for (const lines of [
      ["/mcp__readyomu__explain_select", "ionx"],
      ["x/mcp__readyomu__explain_selec", "tion"],
      ["/mcp__readyomu__explain_select", "ion", "more"],
      // The user broke the line there: the first one is not full.
      ["/mcp__readyomu__explain", "_selection"],
    ])
      expect(hasEcho(await pasted(lines, 34), REQUEST)).toBe(false);
  });

  it("is not read with the cursor in another place, or without the borders", async () => {
    const lines = ["/mcp__readyomu__explain_select", "ion"];
    expect(hasEcho(await pasted(lines, 34, [1, 5]), REQUEST)).toBe(false);
    expect(hasEcho(await pasted(lines, 34, [2, 4]), REQUEST)).toBe(false);
    const border = "─".repeat(34);
    const rows = [`❯ ${lines[0]}`, `  ${lines[1]}`];
    expect(hasEcho(await screen([...rows, border], 1, 5, true, 34), REQUEST)).toBe(false);
    expect(hasEcho(await screen([border, ...rows], 2, 5, true, 34), REQUEST)).toBe(false);
  });
});
