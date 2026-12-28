import { afterEach, describe, expect, it, vi } from "vitest";
import type { PdfDocument, PdfPageHandle } from "./engine";
import { photoOf } from "./photo";

const release = vi.fn();
const draw = vi.fn<PdfPageHandle["draw"]>(() => ({ done: Promise.resolve(), cancel: () => {} }));
const doc = (width: number, height: number): PdfDocument => ({
  pageCount: 9,
  page: async () => ({ size: { width, height }, draw, links: async () => [], release }),
});
/** The size, in bytes, of each kind of file. */
function files(sizes: Record<string, number>) {
  const types: string[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done, type = "") => {
    types.push(type);
    done(new Blob([new Uint8Array(sizes[type] ?? 0)]));
  });
  return types;
}
afterEach(() => vi.unstubAllGlobals());

it("is as big on any screen, and frees the page", async () => {
  files({ "image/png": 10 });
  vi.stubGlobal("devicePixelRatio", 1.5);
  expect(await photoOf(doc(600, 800), 3)).toHaveLength(10);
  expect(draw).toHaveBeenCalledWith(1200 / 600 / 1.5, expect.any(HTMLCanvasElement), null);
  expect(release).toHaveBeenCalledOnce();
});

it("keeps a tall page inside the limit", async () => {
  files({ "image/png": 10 });
  vi.stubGlobal("devicePixelRatio", 1);
  await photoOf(doc(100, 4_000), 0);
  expect(draw).toHaveBeenLastCalledWith(0.5, expect.any(HTMLCanvasElement), null);
});

it("is a JPEG when a PNG would be heavy, as of a scanned page", async () => {
  const types = files({ "image/png": 3 * 1024 * 1024, "image/jpeg": 500 });
  expect(await photoOf(doc(600, 800), 0)).toHaveLength(500);
  expect(types).toEqual(["image/png", "image/jpeg"]);
});

it("frees the page when the drawing fails", async () => {
  release.mockClear();
  draw.mockReturnValueOnce({ done: Promise.reject(new Error("bad page")), cancel: () => {} });
  await expect(photoOf(doc(600, 800), 0)).rejects.toThrow("bad page");
  expect(release).toHaveBeenCalledOnce();
});

describe("a page turned, cut or split", () => {
  const area = { x: 0.5, y: 0.1, w: 0.5, h: 0.8 };

  it("is drawn only in the part on screen, as big as a whole page would be", async () => {
    files({ "image/png": 10 });
    vi.stubGlobal("devicePixelRatio", 1);
    await photoOf(doc(1200, 800), 3, { turn: 0, area });
    // 600 by 640 on screen.
    expect(draw).toHaveBeenLastCalledWith(2, expect.any(HTMLCanvasElement), null, false, area);
  });

  it.each([
    [90, 640, 600, 1200 / 640],
    [180, 600, 640, 2],
    [270, 640, 600, 1200 / 640],
  ] as const)("turned %i degrees, stands as on screen", async (turn, width, height, scale) => {
    vi.stubGlobal("devicePixelRatio", 1);
    const context = { translate: vi.fn(), rotate: vi.fn(), drawImage: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
    const sizes: number[][] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done) {
      sizes.push([this.width, this.height]);
      done(new Blob(["photo"]));
    });
    draw.mockImplementationOnce((_scale, canvas) => {
      Object.assign(canvas as HTMLCanvasElement, { width: 600, height: 640 });
      return { done: Promise.resolve(), cancel: () => {} };
    });
    await photoOf(doc(1200, 800), 3, { turn, area });
    expect(draw).toHaveBeenLastCalledWith(scale, expect.any(HTMLCanvasElement), null, false, area);
    expect(sizes).toEqual([[width, height]]);
    expect(context.translate).toHaveBeenCalledWith(width / 2, height / 2);
    expect(context.rotate).toHaveBeenCalledWith((turn * Math.PI) / 180);
    expect(context.drawImage).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), -300, -320);
  });
});
