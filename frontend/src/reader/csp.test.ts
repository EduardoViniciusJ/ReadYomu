// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The book is protected by three locks: a sandbox without scripts, the CSP and
// the cleaning. This guards the CSP part of T10's decision.
const config = JSON.parse(readFileSync(new URL("../../../backend/tauri.conf.json", import.meta.url), "utf8"));
const { csp, devCsp } = config.app.security as { csp: string; devCsp: string };

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split(";").map((part) => {
      const [name = "", ...sources] = part.trim().split(/\s+/);
      return [name, sources];
    }),
  );
}

describe.each([
  ["csp", csp],
  ["devCsp", devCsp],
])("%s", (_, policy) => {
  const rules = directives(policy);

  it("never lets a script come from anywhere but the app", () => {
    expect(rules.get("script-src")).toEqual(["'self'"]);
    expect(policy).not.toContain("unsafe-eval");
  });

  it("lets books render only from blob: addresses the app creates", () => {
    expect(rules.get("frame-src")).toEqual(["blob:"]);
    for (const name of ["style-src", "img-src", "font-src"]) expect(rules.get(name)).toContain("blob:");
  });

  it("allows blob: nowhere else", () => {
    const withBlob = [...rules].filter(([, sources]) => sources.includes("blob:")).map(([name]) => name);
    expect(withBlob.sort()).toEqual(["font-src", "frame-src", "img-src", "style-src"]);
  });
});

describe("csp", () => {
  it("has no inline styles in production", () => {
    expect(csp).not.toContain("unsafe-inline");
  });
});
