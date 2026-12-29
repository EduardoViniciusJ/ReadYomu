import { expect, it, vi } from "vitest";
import type { ReadingPosition, ReadingStep } from "../../contracts";
import { sampleBackend } from "../../dev/sampleBackend";
import { sideBackend } from "./sideBackend";

const step = (segment: number): ReadingStep => ({ cfi: "", progress: 0.4, segment, offset: 5, visibleEnd: { segment, offset: 9 }, arrivedBy: "reading" });
const placeOf = ({ visibleEnd: _end, arrivedBy: _how, ...place }: ReadingStep): ReadingPosition => place;

function setup() {
  const backend = sampleBackend(0);
  const readingPlace = vi.fn(async () => {});
  return { backend, readingPlace, side: sideBackend(backend, readingPlace) };
}

it("keeps its own place, and never touches that of the reading", async () => {
  const { backend, side } = setup();
  await backend.saveReadingPosition("b1", step(1));
  const save = vi.spyOn(backend, "saveReadingPosition");
  await side.saveReadingPosition("b1", step(7));
  expect(save).not.toHaveBeenCalled();
  expect(await side.getReadingPosition("b1")).toEqual(placeOf(step(7)));
  expect(await backend.getReadingPosition("b1")).toEqual(placeOf(step(1)));
});

it("starts where the reading is now, in a book that was never split", async () => {
  const { backend, readingPlace, side } = setup();
  // The place on screen may not have been saved yet.
  readingPlace.mockImplementation(() => backend.saveReadingPosition("b1", step(3)));
  expect(await side.getReadingPosition("b1")).toEqual(placeOf(step(3)));
  expect(readingPlace).toHaveBeenCalledOnce();
});

it("opens at the reading when its own place cannot be read", async () => {
  const { backend, side } = setup();
  await backend.saveReadingPosition("b1", step(2));
  vi.spyOn(backend, "getSidePlace").mockRejectedValue({ code: "storage" });
  expect(await sideBackend(backend, async () => {}).getReadingPosition("b1")).toEqual(placeOf(step(2)));
  expect(await side.getReadingPosition("b1")).toEqual(placeOf(step(2)));
});

it("opened again right after closing, waits for the last place to be saved", async () => {
  const { backend, side } = setup();
  const set = backend.setSidePlace;
  let release = () => {};
  vi.spyOn(backend, "setSidePlace").mockImplementation(async (id, place) => {
    await new Promise<void>((resolve) => (release = resolve));
    await set(id, place);
  });
  void side.saveReadingPosition("b1", step(9));
  const found = side.getReadingPosition("b1");
  await vi.waitFor(() => expect(backend.setSidePlace).toHaveBeenCalled());
  release();
  expect(await found).toEqual(placeOf(step(9)));
});

it("tells the view that a place was not saved", async () => {
  const { backend, side } = setup();
  vi.spyOn(backend, "setSidePlace").mockRejectedValue({ code: "storage" });
  await expect(side.saveReadingPosition("b1", step(1))).rejects.toEqual({ code: "storage" });
});
