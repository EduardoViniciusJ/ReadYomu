import { describe, expect, it, vi } from "vitest";
import type { FoliateView } from "../../vendor/foliate-js/view.js";
import type { EpubAnnotations } from "../epub/annotations";
import { epubSpeech } from "../speech/epubSpeech";
import { offsetOf, rangeAt } from "../textMatch";
import { epubSpeed } from "./epubSpeed";

function open(html: string, annotations: Partial<EpubAnnotations> | null = null, screen?: [number, number]) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const view = { renderer: { getContents: () => [{ index: 0, doc }], scrollToAnchor: vi.fn() }, book: { sections: [{}] } } as unknown as FoliateView;
  const visible = () => (screen ? rangeAt(doc.body, ...screen) : null);
  return { doc, source: epubSpeed(epubSpeech({ view, language: "en", visible }), () => annotations as EpubAnnotations | null) };
}

describe("epubSpeed", () => {
  it("gives the sentences of the book, and which ones end a paragraph", async () => {
    const { source, doc } = open("<p>One two. Three.</p><p>Four.</p>");
    const cursor = source.open();
    const found = [await cursor.next(), await cursor.next(), await cursor.next()];
    expect(found.map((sentence) => [sentence?.text, sentence?.endsBlock])).toEqual([["One two.", false], ["Three.", true], ["Four.", true]]);
    expect(found[0]?.chapter).toBe(doc);
    expect(await cursor.next()).toBeNull();
  });

  it("asks for the place of exactly the sentence", async () => {
    const placeAt = vi.fn((_range: Range) => null);
    const { source } = open("<p>One.\n  Two   three.</p>", { placeAt });
    const cursor = source.open();
    await cursor.next();
    (await cursor.next())?.place();
    expect(placeAt.mock.calls[0]?.[0].toString()).toBe("Two   three.");
  });

  it("says where the highlights are in the text it shows, whatever the blanks of the page", async () => {
    let page: Document;
    const highlightsIn = vi.fn((range: Range) => {
      const text = page.body.textContent ?? "";
      expect(offsetOf(page.body, range.startContainer, range.startOffset)).toBe(text.indexOf("Two"));
      return [
        { id: "word", start: text.indexOf("three"), end: text.indexOf("three") + 5 },
        { id: "all", start: 0, end: text.length },
      ];
    });
    const { source, doc } = open("<p>One. Two \n  three four.</p>", { highlightsIn });
    page = doc;
    const cursor = source.open();
    await cursor.next();
    const sentence = await cursor.next();
    expect(sentence?.text).toBe("Two three four.");
    expect(sentence?.marks()).toEqual([{ id: "word", start: 4, end: 9 }, { id: "all", start: 0, end: 15 }]);
  });

  it("knows whether a word is on screen", async () => {
    const { source } = open("<p>One two three four.</p>", null, [0, 8]);
    const sentence = await source.open().next();
    expect([sentence?.isOnScreen(4), sentence?.isOnScreen(14)]).toEqual([true, false]);
  });

  it("knows whether the user selected text", () => {
    const { source, doc } = open("<p>One.</p>");
    vi.spyOn(doc, "getSelection").mockReturnValue({ isCollapsed: false } as Selection);
    expect(source.hasSelection()).toBe(true);
    vi.spyOn(doc, "getSelection").mockReturnValue({ isCollapsed: true } as Selection);
    expect(source.hasSelection()).toBe(false);
  });
});
