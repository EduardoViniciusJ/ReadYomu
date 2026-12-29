import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { BookSelection } from "../types";
import type { PdfDocument } from "./engine";
import { usePageLabels } from "./usePageLabels";

const selection = { text: "a", place: { anchor: { parts: [{ page: 1, start: 0, end: 1 }, { page: 2, start: 0, end: 1 }] } } } as unknown as BookSelection;
const doc = (labels: PdfDocument["labels"]) => ({ pageCount: 3, labels }) as unknown as PdfDocument;

async function withLabels(labels: PdfDocument["labels"], of = selection) {
  const opened = doc(labels);
  const { result } = renderHook(() => usePageLabels(opened));
  await act(async () => {});
  return result.current(of);
}

describe("the page labels of a PDF", () => {
  it("go with the first and last sheets of the selection", async () => {
    const found = await withLabels(async () => ["i", "ii", "1"]);
    expect(found.printed).toEqual({ first: "ii", last: "1" });
  });

  it("are left out when the PDF declares none or cannot tell", async () => {
    expect((await withLabels(async () => null)).printed).toBeUndefined();
    expect((await withLabels(() => Promise.reject(new Error("broken")))).printed).toBeUndefined();
    expect((await withLabels(undefined)).printed).toBeUndefined();
  });
});
