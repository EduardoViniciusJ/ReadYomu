// Closing the real foliate view when no chapter, or not all of one, got on screen.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../vendor/foliate-js/view.js";
import type { FoliateBook, FoliateView } from "../../vendor/foliate-js/view.js";
import { stubFoliateDom } from "./fixtures/foliateDom";

beforeEach(() => {
  stubFoliateDom();
  // foliate only logs the chapter it could not load.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** A book whose chapters come out of `load`. */
async function opened(...loads: (() => unknown)[]) {
  const view = document.createElement("foliate-view") as FoliateView;
  document.body.append(view);
  const sections = loads.map((load, index) => ({ id: `c${index}`, linear: "yes", size: 1, load, unload: () => {} }));
  await view.open({ sections, toc: [], metadata: {}, rendition: {} } as unknown as FoliateBook);
  return view;
}

const start = (view: FoliateView) => view.init({ lastLocation: null, showTextStart: true });

describe("closing a book foliate could not show", () => {
  it("closes after its first chapter failed to load", async () => {
    const view = await opened(() => Promise.reject(new Error("missing")));
    await start(view);
    expect(() => view.close()).not.toThrow();
  });

  it("closes while the first chapter is still loading", async () => {
    const view = await opened(() => new Promise(() => {}));
    void start(view);
    expect(() => view.close()).not.toThrow();
  });

  it("closes a book with no chapters", async () => {
    const view = await opened();
    await start(view);
    expect(() => view.close()).not.toThrow();
  });

  it("closes on a chapter whose page has no body, as one that is only a drawing", async () => {
    // jsdom loads nothing in a frame, so the frame's document is put there by hand.
    const drawing = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg"/>', "image/svg+xml");
    vi.spyOn(HTMLIFrameElement.prototype, "contentDocument", "get").mockReturnValue(drawing);
    const load = vi.fn(async () => "blob:drawing");
    const view = await opened(load);
    void start(view);
    // The frame is there, waiting for a page that never comes.
    await vi.waitFor(() => expect(load).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve));
    expect(() => view.close()).not.toThrow();
  });
});
