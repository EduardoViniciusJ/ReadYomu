import { readdirSync, readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AgentMark } from "./AgentMark";

const FOLDER = "src/reader/terminal/logos";

describe("the logos of the AI programs", () => {
  afterEach(cleanup);

  it("says the name once to screen readers", () => {
    const { container } = render(<AgentMark agent="codex" name="Codex" />);
    expect(container.textContent).toBe("Codex");
    expect(screen.queryAllByRole("img")).toHaveLength(0);
  });

  it("uses a file of the app for each theme", () => {
    for (const agent of ["claude", "codex", "opencode"] as const) {
      const { container } = render(<AgentMark agent={agent} name={agent} />);
      const files = [...container.querySelectorAll("img")].map((image) => image.getAttribute("src"));
      expect(new Set(files).size).toBe(2);
      for (const file of files) expect(file).toMatch(/^\/.*\.svg$/);
    }
  });

  it("keeps files that load and run nothing", () => {
    const files = readdirSync(FOLDER);
    expect(files).toHaveLength(6);
    for (const file of files) expect(readFileSync(`${FOLDER}/${file}`, "utf8")).not.toMatch(/<script|<foreignObject|href=|url\((?!#)|@import|\son\w+=/i);
  });
});
