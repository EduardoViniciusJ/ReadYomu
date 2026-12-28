import { describe, expect, it, vi } from "vitest";
import type { FoliateView } from "../../vendor/foliate-js/view.js";
import { epubProgress } from "./epubProgress";

const places = { locate: vi.fn(), find: ({ segment, offset }: { segment: number; offset: number }) => ({ index: segment, offset }) };

function view(chapters: string[]) {
  const createDocument = vi.fn((index: number) => new DOMParser().parseFromString(chapters[index] ?? "", "text/html"));
  return {
    createDocument,
    view: {
      book: { sections: chapters.map((_, index) => ({ createDocument: async () => createDocument(index) })) },
      getSectionFractions: () => [0, 0.5, 1],
    } as unknown as FoliateView,
  };
}

describe("epubProgress", () => {
  it("places each one inside its section, reading a section once", async () => {
    const { view: book, createDocument } = view(["<body>0123456789</body>", "<body><script>zzzzzzzzzz</script>abcd</body>"]);
    const found = await epubProgress(book, () => places)([
      { segment: 0, offset: 5 },
      { segment: 1, offset: 2 },
      { segment: 0, offset: 10 },
    ]);
    expect(found).toEqual([0.25, 0.75, 0.5]);
    expect(createDocument).toHaveBeenCalledTimes(2);
  });

  it("knows nothing while the book opens", async () => {
    await expect(epubProgress(view([]).view, () => null)([{ segment: 0, offset: 0 }])).resolves.toEqual([null]);
  });
});
