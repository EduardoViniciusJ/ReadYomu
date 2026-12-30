import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { WordEntry, WordSenses as Senses } from "../../translation/contracts";
import { WordSenses } from "./WordSenses";

afterEach(cleanup);

const entry = (pos: string | null, ...texts: string[]): WordEntry => ({ pos, ipa: null, note: null, senses: texts.map((text) => ({ text, hint: null, region: null })) });
const senses = (...entries: WordEntry[]): Senses => ({ word: "went", base: "go", credit: { name: "x", license: null, url: null }, entries, chosen: null });

it("lists the senses by part of speech, with the base form", () => {
  const { container } = render(<WordSenses senses={senses(entry("verb", "ir", "partir"), entry(null, "ida"))} />);
  expect(container.querySelector("p")?.textContent).toBe("went (go)");
  expect([...container.querySelectorAll("dl > div")].map((line) => line.textContent)).toEqual(["verbir, partir", "ida"]);
});

it("writes markup as text", () => {
  const { container } = render(<WordSenses senses={senses(entry("<b>verb</b>", '<img src=x onerror="alert(1)">'))} />);
  expect(container.querySelector("img, b")).toBeNull();
  expect(container.textContent).toContain("<img src=x");
});

it("shows nothing without senses", () => {
  const { container } = render(<WordSenses senses={senses(entry("verb"))} />);
  expect(container.innerHTML).toBe("");
});
