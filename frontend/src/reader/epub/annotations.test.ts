import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookNote, Highlight, HighlightPlace, PassageRequest } from "../../contracts";
import * as CFI from "../../vendor/foliate-js/epubcfi.js";
import type { FoliateView } from "../../vendor/foliate-js/view.js";
import { rangeAt } from "../textMatch";
import type { BookSelection } from "../types";
import { EpubAnnotations } from "./annotations";
import { type Places, textPlaces } from "./places";
import { paragraphsOf, sectionHtml, sectionsOf } from "./text";

// jsdom has no layout: every piece of text is a small box on screen.
const original = Range.prototype.getClientRects;
beforeEach(() => {
  Range.prototype.getClientRects = () => [new DOMRect(100, 10, 50, 20)] as unknown as DOMRectList;
  vi.stubGlobal(
    "DOMRect",
    class {
      constructor(
        public left = 0,
        public top = 0,
        public width = 0,
        public height = 0,
      ) {}
      get right() {
        return this.left + this.width;
      }
    },
  );
});
afterEach(() => {
  Range.prototype.getClientRects = original;
  vi.unstubAllGlobals();
});

const epubPlaces: Places = { locate: ({ index, offset }) => ({ segment: index, offset }), find: ({ segment, offset }) => ({ index: segment, offset }) };

/** foliate with its real CFIs, but without drawing the pages. */
function open(chapters: string[], places: Places = epubPlaces, format: "epub" | "txt" = "epub") {
  const parse = (index: number) => new DOMParser().parseFromString(chapters[index] ?? "", "text/html");
  const overlayer = { add: vi.fn(), remove: vi.fn(), hitTest: vi.fn((): [string, unknown] | [] => []) };
  let shown = { index: 0, doc: parse(0), overlayer };
  const view = {
    renderer: { getContents: () => [shown] },
    book: { sections: chapters.map((_, index) => ({ createDocument: async () => parse(index) })) },
    getBoundingClientRect: () => new DOMRect(0, 0, 800, 600),
    getCFI: (index: number, range: Range) => CFI.joinIndir(CFI.fake.fromIndex(index), CFI.fromRange(range)),
    resolveCFI: (cfi: string) => {
      const parts = CFI.parse(cfi);
      const index = CFI.fake.toIndex((parts.parent ?? parts).shift());
      return { index, anchor: (doc: Document) => CFI.toRange(doc, parts) };
    },
  } as unknown as FoliateView;
  const listeners = { onSelection: vi.fn(), onAnnotation: vi.fn(), onHighlightMoved: vi.fn(), onHighlightLost: vi.fn() };
  const onEmptyClick = vi.fn();
  const annotations = new EpubAnnotations(view, places, format, () => 680, () => listeners, onEmptyClick);
  annotations.watch(shown.doc);
  return {
    annotations,
    view,
    overlayer,
    listeners,
    onEmptyClick,
    doc: () => shown.doc,
    go: (index: number) => {
      shown = { index, doc: parse(index), overlayer };
      annotations.watch(shown.doc);
      annotations.moved();
    },
    /** Selects a text as the mouse does. */
    select: async (text: string, through = text): Promise<BookSelection> => {
      const { body } = shown.doc;
      const all = body.textContent ?? "";
      const range = rangeAt(body, all.indexOf(text), all.indexOf(through) + through.length);
      const selection = { rangeCount: 1, isCollapsed: false, getRangeAt: () => range, removeAllRanges: () => {} };
      vi.spyOn(shown.doc, "getSelection").mockReturnValue(selection as unknown as Selection);
      listeners.onSelection.mockClear();
      shown.doc.dispatchEvent(new Event("pointerup"));
      await vi.waitFor(() => expect(listeners.onSelection).toHaveBeenCalled());
      return listeners.onSelection.mock.calls[0]?.[0];
    },
    /** Another chapter, not yet told to the annotations. */
    turn: (index: number) => {
      shown = { index, doc: parse(index), overlayer };
      annotations.watch(shown.doc);
    },
    painted: () => overlayer.add.mock.calls.map(([id]) => id),
  };
}

const saved = (place: HighlightPlace | null, more: Partial<Highlight> = {}): Highlight => ({
  ...(place as HighlightPlace),
  id: "h1",
  color: "green",
  note: null,
  orphan: false,
  source: "user",
  chapter: null,
  page: null,
  createdAt: 0,
  updatedAt: 0,
  ...more,
});

const ONE = `<body><h1>Um</h1><p>A avó disse: “coração 👩‍👩‍👧 aberto”.</p><p>O mar <em>não</em> respondeu.</p></body>`;
const TWO = `<body><h1>Dois</h1><p>Outro capítulo, com outras palavras dentro.</p></body>`;

describe("EpubAnnotations", () => {
  it("tells where a selection ends and all it takes of the screen", async () => {
    const { select } = open([ONE, TWO]);
    Range.prototype.getClientRects = function (this: Range) {
      return [this.toString().includes("mar") ? new DOMRect(100, 40, 60, 20) : new DOMRect(120, 10, 200, 20)] as unknown as DOMRectList;
    };
    const { rect, area } = await select("aberto", "O mar");
    expect(rect).toMatchObject({ left: 100, top: 40, width: 60, height: 20 });
    expect(area).toMatchObject({ left: 100, top: 10, width: 220, height: 50 });
  });

  it("tells the place, the text and what is around a selection", async () => {
    const { select } = open([ONE, TWO]);
    const { place, text } = await select("coração 👩‍👩‍👧 aberto");
    expect(text).toBe("coração 👩‍👩‍👧 aberto");
    expect(place).toEqual({
      segment: 0,
      offset: 16,
      anchor: { cfi: expect.stringMatching(/^epubcfi\(.+\)$/) },
      quote: "coração 👩‍👩‍👧 aberto",
      prefix: "UmA avó disse: “",
      suffix: "”.O mar não respondeu.",
    });
  });

  it("tells where a selection ends in the raw text, not by the size of its readable text", async () => {
    const book = open([ONE, TWO]);
    expect((await book.select("coração 👩‍👩‍👧 aberto")).end).toEqual({ segment: 0, offset: 39 });
    // The quote has a line break between the paragraphs; the raw text has none.
    const across = await book.select("aberto", "O mar não");
    expect(across.place?.quote.length).toBe(18);
    expect(across.end).toEqual({ segment: 0, offset: 50 });
  });

  it("paints a highlight again when the book reopens, across paragraphs too", async () => {
    const { place } = await open([ONE, TWO]).select("aberto", "O mar não");
    expect(place?.quote).toBe("aberto”.\nO mar não");
    const again = open([ONE, TWO]);
    again.annotations.update([saved(place)], []);
    expect(again.painted()).toEqual(["h1"]);
    expect(again.listeners.onHighlightMoved).not.toHaveBeenCalled();
  });

  it("paints only the chapter on screen, and takes a deleted highlight away", async () => {
    const book = open([ONE, TWO]);
    const { place } = await book.select("O mar");
    const highlights = [saved(place)];
    book.go(1);
    book.annotations.update(highlights, []);
    expect(book.painted()).toEqual([]);
    book.go(0);
    expect(book.painted()).toEqual(["h1"]);
    book.annotations.update([], []);
    expect(book.overlayer.remove).toHaveBeenCalledExactlyOnceWith("h1");
  });

  it("says where the highlights of the chapter on screen are, and not the others", async () => {
    const book = open([ONE, TWO]);
    const { place } = await book.select("O mar");
    book.annotations.update([saved(place)], []);
    expect(book.annotations.highlightRanges().map(String)).toEqual(["O mar"]);
    book.go(1);
    expect(book.annotations.highlightRanges()).toEqual([]);
    book.go(0);
    book.annotations.update([], []);
    expect(book.annotations.highlightRanges()).toEqual([]);
  });

  it("finds the text in another place of the chapter, once", async () => {
    const { place } = await open([ONE, TWO]).select("O mar não respondeu");
    const changed = open([ONE.replace("<h1>", "<p>Um parágrafo novo.</p><h1>"), TWO]);
    const highlight = saved(place);
    changed.annotations.update([highlight], []);
    expect(changed.painted()).toEqual(["h1"]);
    const [id, moved] = changed.listeners.onHighlightMoved.mock.calls[0] ?? [];
    expect(id).toBe("h1");
    expect(moved).toMatchObject({ quote: "O mar não respondeu", offset: (place?.offset ?? 0) + "Um parágrafo novo.".length });
    // As Rust answers, with the new place: nothing left to look for.
    changed.annotations.update([{ ...highlight, ...moved }], []);
    expect(changed.listeners.onHighlightMoved).toHaveBeenCalledOnce();
    expect(changed.listeners.onHighlightLost).not.toHaveBeenCalled();
  });

  it("finds the text in a chapter nearby", async () => {
    const { place } = await open([ONE, TWO]).select("O mar não respondeu");
    const changed = open([TWO, TWO, ONE.replace("<h1>", "<script>var mar = 1;</script><h1>")]);
    changed.annotations.update([saved(place)], []);
    await vi.waitFor(() => expect(changed.listeners.onHighlightMoved).toHaveBeenCalled());
    const [, moved] = changed.listeners.onHighlightMoved.mock.calls[0] ?? [];
    expect(moved).toMatchObject({ segment: 2, offset: place?.offset });
  });

  it("tells, once, when the text is nowhere, and looks again for an orphan", async () => {
    const { place } = await open([ONE, TWO]).select("O mar não respondeu");
    const changed = open([TWO, TWO]);
    const highlight = saved(place, { note: "guardada" });
    changed.annotations.update([highlight], []);
    await vi.waitFor(() => expect(changed.listeners.onHighlightLost).toHaveBeenCalledExactlyOnceWith("h1"));
    changed.annotations.update([{ ...highlight, orphan: true }], []);
    expect(changed.painted()).toEqual([]);

    const back = open([ONE, TWO]);
    back.annotations.update([{ ...highlight, orphan: true }], []);
    expect(back.listeners.onHighlightMoved).toHaveBeenCalledOnce();
  });

  it("opens a highlight clicked, unless a link was", async () => {
    const book = open([ONE, TWO]);
    const { place } = await book.select("O mar");
    book.annotations.update([saved(place)], []);
    book.overlayer.hitTest.mockReturnValue(["h1", null]);
    const { body } = book.doc();
    body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    // Still selecting: not a click on the highlight.
    expect(book.listeners.onAnnotation).not.toHaveBeenCalled();
    vi.spyOn(book.doc(), "getSelection").mockReturnValue(null);
    body.addEventListener("click", (event) => event.preventDefault(), { once: true });
    body.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(book.listeners.onAnnotation).not.toHaveBeenCalled();
    body.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(book.listeners.onAnnotation).toHaveBeenCalledWith(expect.objectContaining({ kind: "highlight", id: "h1" }));
  });

  it("goes around the highlights on screen", async () => {
    const book = open([ONE, TWO]);
    const [one, two] = [await book.select("coração"), await book.select("O mar")];
    book.annotations.update([saved(one.place), saved(two.place, { id: "h2" })], []);
    expect(book.annotations.nextHighlight(null)?.id).toBe("h1");
    expect(book.annotations.nextHighlight("h1")?.id).toBe("h2");
    expect(book.annotations.nextHighlight("h2")?.id).toBe("h1");
  });

  it("marks a note in the chapter of its place, and ignores a broken place", async () => {
    const book = open([ONE, TWO]);
    const { place } = await book.select("O mar");
    const note = { id: "n1", segment: 0, offset: 0, anchor: place?.anchor as { cfi: string }, body: "x", source: "user", chapter: null, page: null, createdAt: 0, updatedAt: 0 } satisfies BookNote;
    book.annotations.update([], [note, { ...note, id: "n2", anchor: { cfi: "epubcfi(/6/2!/4/900/1:7)" } }, { ...note, id: "n3", segment: null, offset: null, anchor: null }]);
    expect(book.annotations.noteMarks()).toEqual([{ id: "n1", top: 10 }]);
    book.go(1);
    expect(book.annotations.noteMarks()).toEqual([]);
  });

  it("tells when a selection ends", async () => {
    const book = open([ONE, TWO]);
    await book.select("O mar");
    vi.spyOn(book.doc(), "getSelection").mockReturnValue({ rangeCount: 1, isCollapsed: true } as Selection);
    book.doc().dispatchEvent(new Event("selectionchange"));
    expect(book.listeners.onSelection).toHaveBeenLastCalledWith(null);
  });

  it("says which selections the marker may paint: dragged, not clicked", async () => {
    const book = open([ONE, TWO]);
    const press = async (from: number, to: number) => {
      // Leaves the text selected; the press that counts comes next.
      await book.select("O mar");
      book.listeners.onSelection.mockClear();
      book.doc().dispatchEvent(new MouseEvent("pointerdown", { clientX: from }));
      book.doc().dispatchEvent(new MouseEvent("pointerup", { clientX: to }));
      await vi.waitFor(() => expect(book.listeners.onSelection).toHaveBeenCalled());
      return book.listeners.onSelection.mock.calls.at(-1)?.[0];
    };
    expect((await press(10, 90)).markable).toBe(true);
    expect((await press(10, 10)).markable).toBeUndefined();
  });
});

describe("EpubAnnotations in a TXT", () => {
  const FILE = "Primeiro  parágrafo,\r\ncom coração 😀 nele.\r\n\r\nSegundo parágrafo do arquivo.\r\n\r\nTerceiro e último.";
  const openFile = (text: string, size: number) => {
    const sections = sectionsOf(paragraphsOf(text), size);
    return open(sections.map((paragraphs) => sectionHtml(paragraphs, "t", null)), textPlaces(sections), "txt");
  };

  it("keeps where the text is in the file", async () => {
    const { place } = await openFile(FILE, 1000).select("parágrafo, com coração 😀", "nele");
    const { start, end } = place?.anchor as { start: number; end: number };
    expect(FILE.slice(start, end)).toBe("parágrafo,\r\ncom coração 😀 nele");
    expect(place).toMatchObject({ segment: 0, offset: start });
  });

  it("follows the text when the app splits the file in other sections", async () => {
    const { place } = await openFile(FILE, 1000).select("Terceiro e último");
    const split = openFile(FILE, 10);
    split.go(2);
    split.annotations.update([saved(place)], []);
    expect(split.painted()).toEqual(["h1"]);
    const [, moved] = split.listeners.onHighlightMoved.mock.calls[0] ?? [];
    expect(moved).toMatchObject({ offset: place?.offset, anchor: { start: place?.offset } });
  });
});

describe("the place of a passage the AI wants", () => {
  const passage = (segment: number, start: number, end: number, text: string): PassageRequest => ({
    requestId: "r1",
    bookId: "b1",
    waitMs: 1000,
    parts: [{ segment, start, end, text }],
    prefix: "",
    suffix: "",
  });

  it("is the one a selection gives, also in a chapter that is not on screen", async () => {
    const book = open([ONE, TWO]);
    const place = await book.annotations.locate(passage(1, 4, 19, "Outro capítulo,"));
    expect(place).toMatchObject({ segment: 1, offset: 4, quote: "Outro capítulo," });
    // The page on screen stays where it was.
    expect(book.doc().body.textContent).toContain("coração");
    expect(book.listeners.onSelection).not.toHaveBeenCalled();
    book.go(1);
    expect(place).toEqual((await book.select("Outro capítulo,")).place);
    book.annotations.update([saved(place as HighlightPlace)], []);
    expect(book.painted()).toEqual(["h1"]);
  });

  it("is refused in a book with fixed pages, which would never show the highlight", async () => {
    const { annotations, view } = open([ONE, TWO]);
    view.book.rendition = { layout: "pre-paginated" };
    expect(await annotations.locate(passage(1, 4, 19, "Outro capítulo,"))).toBe("fixed_layout");
  });

  it("does not count what a script or a style has, as on screen", async () => {
    const { annotations } = open([`<body><style>p { color: red }</style><p>O mar.</p></body>`]);
    expect(await annotations.locate(passage(0, 0, 6, "O mar."))).toMatchObject({ offset: 0, quote: "O mar." });
  });

  it("is null when the text there is another one, or there is no such chapter", async () => {
    const { annotations } = open([ONE, TWO]);
    expect(await annotations.locate(passage(1, 5, 20, "Outro capítulo,"))).toBeNull();
    expect(await annotations.locate(passage(7, 0, 5, "Outro"))).toBeNull();
    expect(await annotations.locate({ ...passage(0, 0, 2, "Um"), parts: [] })).toBeNull();
  });

  it("in a TXT counts from the start of the file, inside one section", async () => {
    const file = "Primeiro  parágrafo,\r\ncom coração.\r\n\r\nSegundo parágrafo.";
    const openFile = (size: number) => {
      const sections = sectionsOf(paragraphsOf(file), size);
      return open(sections.map((paragraphs) => sectionHtml(paragraphs, "t", null)), textPlaces(sections), "txt").annotations;
    };
    const of = (text: string) => passage(0, file.indexOf(text), file.indexOf(text) + text.length, text);
    const text = "parágrafo,\r\ncom coração";
    expect(await openFile(1000).locate(of(text))).toMatchObject({ offset: file.indexOf(text), quote: "parágrafo, com coração" });
    expect(await openFile(10).locate(of("Segundo"))).toMatchObject({ offset: file.indexOf("Segundo"), quote: "Segundo" });
    expect(await openFile(10).locate(of("coração.\r\n\r\nSegundo"))).toBeNull();
  });
});

describe("a click on the page", () => {
  const press = (target: EventTarget) => {
    target.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 30 }));
  };

  it("on nothing in particular says where it was, for turning the page", () => {
    const { doc, onEmptyClick } = open(["<p>The sea was calm.</p>"]);
    press(doc().body);
    expect(onEmptyClick).toHaveBeenCalledExactlyOnceWith(30);
  });

  it("on a link or a highlight is not for turning", async () => {
    const { annotations, doc, select, overlayer, listeners, onEmptyClick } = open(['<p>The sea was <a href="x">calm</a>.</p>']);
    const link = doc().querySelector("a") as Element;
    // foliate follows the link itself.
    link.addEventListener("click", (event) => event.preventDefault());
    press(link);
    const { place } = await select("sea");
    vi.spyOn(doc(), "getSelection").mockReturnValue(null);
    doc().dispatchEvent(new Event("selectionchange"));
    annotations.update([saved(place)], []);
    overlayer.hitTest.mockReturnValue(["h1", null]);
    press(doc().body);
    expect(listeners.onAnnotation).toHaveBeenCalledOnce();
    expect(onEmptyClick).not.toHaveBeenCalled();
  });

  it("that only takes a selection away does not turn; the next one does", async () => {
    const { doc, select, onEmptyClick } = open(["<p>The sea was calm.</p>"]);
    await select("sea");
    doc().body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    // The browser drops the selection between the press and the click.
    vi.spyOn(doc(), "getSelection").mockReturnValue({ rangeCount: 0, isCollapsed: true } as unknown as Selection);
    doc().dispatchEvent(new Event("selectionchange"));
    doc().body.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 30 }));
    expect(onEmptyClick).not.toHaveBeenCalled();
    press(doc().body);
    expect(onEmptyClick).toHaveBeenCalledOnce();
  });
});

describe("the highlight jumped to", () => {
  const framed = (overlayer: { add: ReturnType<typeof vi.fn> }, call = -1) => {
    const draw = overlayer.add.mock.calls.at(call)?.[2] as (rects: DOMRect[]) => SVGElement;
    return draw([new DOMRect(10, 10, 50, 20)]).querySelector("[data-flash]") !== null;
  };

  it("blinks once, and not on the next drawing", async () => {
    const { annotations, overlayer, select } = open([ONE, TWO]);
    const highlight = saved((await select("O mar")).place);
    annotations.update([highlight], []);
    expect(framed(overlayer)).toBe(false);
    annotations.flash("h1");
    expect(framed(overlayer)).toBe(true);
    annotations.update([highlight], []);
    expect(framed(overlayer)).toBe(false);
  });

  it("blinks when its chapter shows up", async () => {
    const { annotations, overlayer, select, go } = open([ONE, TWO]);
    go(1);
    const highlight = saved((await select("outras palavras")).place);
    go(0);
    annotations.update([highlight], []);
    annotations.flash("h1");
    expect(overlayer.add).not.toHaveBeenCalled();
    go(1);
    expect(framed(overlayer)).toBe(true);
  });
});

describe("a saved word", () => {
  const onWord = vi.fn();

  beforeEach(() => onWord.mockClear());

  /** A click where jsdom puts every text: from 100 to 150 across, 10 to 30 down. */
  function click(at: { x: number; y: number }, words: string[]) {
    Range.prototype.getClientRects = () => [{ left: 100, right: 150, top: 10, bottom: 30, width: 50, height: 20 }] as unknown as DOMRectList;
    const book = open([ONE, TWO]);
    Object.assign(book.listeners, { vocabulary: { words, onWord } });
    book.annotations.paintWords();
    book.doc().body.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: at.x, clientY: at.y }));
    return book;
  }

  it("tells the word clicked, and the click does nothing else", () => {
    const { onEmptyClick } = click({ x: 120, y: 20 }, ["mar"]);
    expect(onWord).toHaveBeenCalledWith("mar", expect.anything());
    expect(onEmptyClick).not.toHaveBeenCalled();
  });

  it("leaves a click beside it to the page", () => {
    const { onEmptyClick } = click({ x: 400, y: 20 }, ["mar"]);
    expect(onWord).not.toHaveBeenCalled();
    expect(onEmptyClick).toHaveBeenCalled();
  });

  it("underlines a new chapter also when the highlights arrive first", () => {
    const book = open([ONE, TWO]);
    const getClientRects = () => [{ left: 100, right: 150, top: 10, bottom: 30, width: 50, height: 20 }] as unknown as DOMRectList;
    Range.prototype.getClientRects = getClientRects;
    Object.assign(book.listeners, { vocabulary: { words: ["capítulo"], onWord } });
    book.annotations.moved();
    // The chapter changes, and the highlights are told before the place.
    book.turn(1);
    book.annotations.update([], []);
    book.annotations.moved();
    book.doc().body.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 120, clientY: 20 }));
    expect(onWord).toHaveBeenCalledWith("capítulo", expect.anything());
  });
});
