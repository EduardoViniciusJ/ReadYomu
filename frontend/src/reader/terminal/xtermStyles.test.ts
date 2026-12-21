// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ADOPTED_STYLE_MODULE, rewriteXtermStyles } from "./xtermStyles";

// The real file that goes into the build.
const library = readFileSync(new URL("../../../node_modules/@xterm/xterm/lib/xterm.mjs", import.meta.url), "utf8");

describe("the terminal library in the build", () => {
  it("writes no inline style the CSP would block", () => {
    const rewritten = rewriteXtermStyles(library);
    expect(rewritten).not.toMatch(/createElement\(["']style["']\)/);
    expect(rewritten).not.toMatch(/setAttribute\(["']style["']/);
    expect(rewritten).not.toContain("innerHTML");
    expect(rewritten.match(/__readyomuAdoptedStyle\(/g)).toHaveLength(3);
    expect(rewritten).toContain(`.style.cssText+=`);
    expect(rewritten.startsWith(`import { adoptedStyle as __readyomuAdoptedStyle } from ${JSON.stringify(ADOPTED_STYLE_MODULE)};`)).toBe(true);
  });

  it("stops the build when a new version has more or fewer of them", () => {
    const one = 'n.mainDocument.createElement("style")';
    expect(library).toContain(one);
    expect(() => rewriteXtermStyles(library.replace(one, "null"))).toThrow(/@xterm\/xterm changed: 2 <style> elements/);
    expect(() => rewriteXtermStyles(`${library};document.createElement("style")`)).toThrow(/4 <style> elements/);
    expect(() => rewriteXtermStyles(`${library};e.setAttribute("style","color:red")`)).toThrow(/still writes inline styles/);
  });
});
