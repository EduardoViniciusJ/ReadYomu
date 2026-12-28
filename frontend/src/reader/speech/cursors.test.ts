import { describe, expect, it, vi } from "vitest";
import type { FoliateView } from "../../vendor/foliate-js/view.js";
import { lineAt, restoreSheets, stubSheets } from "../pdf/testSheets";
import { rangeAt } from "../textMatch";
import { epubSpeech } from "./epubSpeech";
import { pdfSpeech } from "./pdfSpeech";
import type { SpeechCursor } from "./types";

const page = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");

async function all(cursor: SpeechCursor) {
  const texts: string[] = [];
  for (let sentence = await cursor.next(); sentence; sentence = await cursor.next()) texts.push(sentence.text);
  return texts;
}

/** A book of sections, one on screen at a time. */
function fakeView(sections: { html: string; linear?: string }[]) {
  let index = 0;
  let doc = page(sections[0]!.html);
  const renderer = {
    getContents: () => [{ index, doc }],
    goTo: vi.fn(async (target: { index: number }) => {
      index = target.index;
      doc = page(sections[index]!.html);
    }),
    scrollToAnchor: vi.fn(async () => {}),
  };
  const view = { renderer, book: { sections } } as unknown as FoliateView;
  /** A link in the book, followed without the reader knowing. */
  const follow = (next: number) => void renderer.goTo({ index: next });
  return { view, renderer, follow, doc: () => doc };
}

describe("epubSpeech", () => {
  it("goes on through the sections, over the ones with nothing to say", async () => {
    const { view } = fakeView([{ html: "<p>One. Two.</p>" }, { html: "<img>" }, { html: "<p>Aside.</p>", linear: "no" }, { html: "<p>Three.</p>" }]);
    const cursor = epubSpeech({ view, language: "en", visible: () => null }).open();
    expect(await all(cursor)).toEqual(["One.", "Two.", "Three."]);
  });

  it("starts at the first sentence that starts on screen", async () => {
    const { view, doc } = fakeView([{ html: "<p>Cut in half here. Whole one. Another.</p>" }]);
    const screen = rangeAt(doc().body, 4, 30);
    const cursor = epubSpeech({ view, language: "en", visible: () => screen }).open();
    expect((await cursor.next())?.text).toBe("Whole one.");
  });

  it("starts at the sentence of the selection", async () => {
    const { view, doc } = fakeView([{ html: "<p>First. Second one. Third.</p>" }]);
    const selected = rangeAt(doc().body, 10, 12);
    const selection = { isCollapsed: false, rangeCount: 1, getRangeAt: () => selected, removeAllRanges: vi.fn() };
    vi.spyOn(doc(), "getSelection").mockReturnValue(selection as unknown as Selection);
    const cursor = epubSpeech({ view, language: "en", visible: () => null }).open();
    expect(await all(cursor)).toEqual(["Second one.", "Third."]);
    expect(selection.removeAllRanges).toHaveBeenCalled();
  });

  it("goes on from the new place when a link in the book changed the section", async () => {
    const { view, follow } = fakeView([{ html: "<p>One. Two.</p>" }, { html: "<p>Skipped.</p>" }, { html: "<p>Linked.</p>" }]);
    const cursor = epubSpeech({ view, language: "en", visible: () => null }).open();
    await cursor.next();
    follow(2);
    expect(await all(cursor)).toEqual(["Linked."]);
  });

  it("turns the page at the very first word past it", async () => {
    const { view, renderer, doc } = fakeView([{ html: "<p>First words. Next page.</p>" }]);
    const screen = rangeAt(doc().body, 0, 13);
    const cursor = epubSpeech({ view, language: "en", visible: () => screen }).open();
    await cursor.next();
    (await cursor.next())!.show();
    expect(renderer.scrollToAnchor).toHaveBeenCalledTimes(1);
  });

  it("turns the page only when the word is not on screen", async () => {
    const { view, renderer, doc } = fakeView([{ html: "<p>A long sentence that goes over the page.</p>" }]);
    const screen = rangeAt(doc().body, 0, 15);
    const cursor = epubSpeech({ view, language: "en", visible: () => screen }).open();
    const sentence = (await cursor.next())!;
    sentence.show();
    sentence.follow(7);
    expect(renderer.scrollToAnchor).not.toHaveBeenCalled();
    sentence.follow(sentence.text.indexOf("page"));
    expect(renderer.scrollToAnchor).toHaveBeenCalledTimes(1);
  });
});

/** Pages whose text is drawn only once they are scrolled to, as in the reader. */
function fakePdf(texts: string[]) {
  const element = document.createElement("div");
  const draw = (number: number) => {
    if (element.querySelector(`[data-page="${number}"]`)) return;
    const holder = document.createElement("div");
    holder.dataset.page = String(number);
    const layer = document.createElement("div");
    layer.innerHTML = texts[number]!;
    layer.dataset.textReady = "true";
    holder.append(layer);
    element.append(holder);
  };
  draw(0);
  const pages = { element: () => element, count: () => texts.length, current: () => 0, readTo: vi.fn((number: number) => void queueMicrotask(() => draw(number))) };
  return { pages, element };
}

describe("pdfSpeech", () => {
  it("reads page after page, over the ones without text", async () => {
    const { pages } = fakePdf(["<span>One.</span>", "", "<span>Two.</span>"]);
    expect(await all(pdfSpeech(pages, "en").open())).toEqual(["One.", "Two."]);
    expect(pages.readTo.mock.calls).toEqual([[1], [2]]);
  });

  it("follows the text to the other half of a split page, and marks it there", async () => {
    const set = vi.fn();
    vi.stubGlobal("CSS", { highlights: { set, delete: vi.fn() } });
    vi.stubGlobal("Highlight", class { constructor(readonly range: Range) {} });
    stubSheets({ width: 600, height: 800 });
    const element = document.createElement("div");
    const text = lineAt("Left one. ", 0.1, 0.1) + lineAt("Right one.", 0.6, 0.1);
    const show = (half: "first" | "second") => {
      const left = half === "first" ? 0 : -600;
      element.innerHTML = `<div data-page="0" data-half="${half}" style="width:600px;height:800px"><div data-sheet="0" style="left:${left}px;top:0;width:1200px;height:800px"><div data-text-ready="true">${text}</div></div></div>`;
    };
    show("first");
    const turnTo = vi.fn(() => queueMicrotask(() => show("second")));
    const pages = { element: () => element, count: () => 1, current: () => 0, readTo: vi.fn(), turnTo };
    const cursor = pdfSpeech(pages, "en").open();
    (await cursor.next())?.show();
    expect(turnTo).not.toHaveBeenCalled();
    const second = await cursor.next();
    expect(second?.text).toBe("Right one.");
    second?.show();
    expect(turnTo).toHaveBeenCalledOnce();
    const marked = () => (set.mock.lastCall?.[1] as { range: Range }).range;
    await vi.waitFor(() => expect(marked().startContainer.parentElement?.closest<HTMLElement>("[data-half]")?.dataset.half).toBe("second"));
    expect(marked().toString()).toBe("Right one.");
    // From the second half on, the reading starts with what is in it.
    expect(await all(pdfSpeech(pages, "en").open())).toEqual(["Right one."]);
    restoreSheets();
    vi.unstubAllGlobals();
  });

  it("waits for a page still being drawn without scrolling to its top", async () => {
    const { pages, element } = fakePdf(["<span>One.</span>"]);
    const layer = element.querySelector<HTMLElement>("[data-text-ready]")!;
    delete layer.dataset.textReady;
    layer.dataset.textLayer = "true";
    const first = pdfSpeech(pages, "en").open().next();
    layer.dataset.textReady = "true";
    expect((await first)?.text).toBe("One.");
    expect(pages.readTo).not.toHaveBeenCalled();
  });
});
