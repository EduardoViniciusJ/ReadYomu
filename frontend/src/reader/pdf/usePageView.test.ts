import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { sampleBackend } from "../../dev/sampleBackend";
import { PLAIN_VIEW } from "./pieces";
import { usePageView } from "./usePageView";

it("changes in both sides of the book at once, and is saved once", async () => {
  const backend = sampleBackend(0);
  const set = vi.spyOn(backend, "setPdfView");
  const open = (id: string) => renderHook(() => usePageView(backend, id, vi.fn()));
  const [left, right, other] = [open("b1"), open("b1"), open("b2")];
  await waitFor(() => expect([left, right, other].map(({ result }) => result.current[0])).toEqual([PLAIN_VIEW, PLAIN_VIEW, PLAIN_VIEW]));
  const split = { ...PLAIN_VIEW, splitPages: true };
  act(() => right.result.current[1](split));
  expect(left.result.current[0]).toEqual(split);
  expect(right.result.current[0]).toEqual(split);
  expect(other.result.current[0]).toEqual(PLAIN_VIEW);
  expect(set).toHaveBeenCalledExactlyOnceWith("b1", split);
});
