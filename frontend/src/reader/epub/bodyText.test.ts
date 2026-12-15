import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanMarkup } from "./clean";

// The same cases run in Rust (crates/formats/src/epub/text.rs). Positions and
// search results are offsets in this text, so both sides must agree on it.
const cases: { name: string; body: string; text: string }[] = JSON.parse(
  readFileSync(`${process.cwd()}/../crates/formats/tests/body_text.json`, "utf8"),
);

describe("the text of a chapter on screen", () => {
  it.each(cases)("is the one Rust extracts: $name", ({ body, text }) => {
    const markup = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>T</title></head><body>${body}</body></html>`;
    const cleaned = cleanMarkup(markup, "application/xhtml+xml", () => "blob:style");
    const page = new DOMParser().parseFromString(cleaned, "application/xhtml+xml");
    expect(page.body.textContent).toBe(text);
  });
});
