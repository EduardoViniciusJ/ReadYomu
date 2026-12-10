import { expect, it } from "vitest";
import { type Messages, messages } from ".";

it("translates every key to every language", () => {
  const source = messages("pt-BR");
  const english = messages("en");
  expect(Object.keys(english).sort()).toEqual(Object.keys(source).sort());
  expect(Object.values({ ...source, ...english }).every((text) => text.trim() !== "")).toBe(true);
});

it("does not compile with a missing key", () => {
  // @ts-expect-error: the typecheck fails if this ever becomes valid.
  const incomplete: Messages = { language: "Language" };
  expect(incomplete).toBeTruthy();
});
