import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Backend, BookSummary } from "../../contracts";
import { SAMPLE_EPUB } from "../../dev/sampleBooks";
import { BlobUrls, openEpub, openText } from "./books";

const made = new Map<string, Blob>();
const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
beforeEach(() => {
  made.clear();
  URL.createObjectURL = (blob: Blob | MediaSource) => {
    const url = `blob:test/${made.size}`;
    made.set(url, blob as Blob);
    return url;
  };
  URL.revokeObjectURL = (url: string) => void made.delete(url);
});
afterEach(() => {
  URL.createObjectURL = original.create;
  URL.revokeObjectURL = original.revoke;
});

const book: BookSummary = {
  id: "t1",
  title: "Notes",
  author: null,
  language: "en",
  format: "txt",
  status: "unread",
  progress: 0,
  lastOpenedAt: null,
  importedAt: 0,
  pageCount: null,
};

describe("openText", () => {
  it("builds a book foliate can show from the whole file", async () => {
    const asked: string[] = [];
    const backend = {
      readBookFile: async (_id: string, path: string) => {
        asked.push(path);
        return new TextEncoder().encode("One.\n\nTwo <script>x</script>.").buffer;
      },
    } as unknown as Backend;
    const urls = new BlobUrls();
    const text = (await openText(backend, book, urls)).book as unknown as {
      sections: { load(): string; unload(): void }[];
      toc: unknown[];
    };
    expect(asked).toEqual([""]);
    expect(text.toc).toEqual([]);
    expect(text.sections).toHaveLength(1);
    const url = text.sections[0]?.load() as string;
    const html = await (made.get(url) as Blob).text();
    expect(html).toContain("<p>One.</p>");
    expect(html).toContain("&#60;script&#62;");
    text.sections[0]?.unload();
    expect(made.has(url)).toBe(false);
  });
});

describe("the pages of a book", () => {
  const never = () => false;
  const epub = (files: Record<string, string>) => {
    const read = vi.fn(async (_id: string, path: string) => new TextEncoder().encode(files[path]).buffer);
    const listBookFiles = async () => Object.entries(files).map(([path, text]) => ({ path, mediaType: null, size: text.length }));
    return { read, opened: openEpub({ listBookFiles, readBookFile: read } as unknown as Backend, "b1", new BlobUrls()) };
  };

  it("are estimated from the text when the publisher marked none", async () => {
    const texts = ["one", "two", "three"].map((name) => {
      const page = new DOMParser().parseFromString(SAMPLE_EPUB[`OEBPS/${name}.xhtml`] ?? "", "application/xhtml+xml");
      return page.body.textContent?.length ?? 0;
    });
    const { opened } = epub(SAMPLE_EPUB);
    const pages = await (await opened).pages(never);
    const total = texts.reduce((sum, length) => sum + length, 0);
    expect(pages).toMatchObject({ approximate: true, last: String(Math.ceil(total / 1500)) });
    const start = Math.floor(((texts[0] ?? 0) + 10) / 1500) + 1;
    expect(pages?.at({ segment: 1, offset: 10 })).toBe(String(start));
  });

  it("are the publisher's when the book has them, without reading the whole book", async () => {
    const nav = SAMPLE_EPUB["OEBPS/nav.xhtml"] ?? "";
    const list = `<nav epub:type="page-list"><ol><li><a href="one.xhtml#c1">ix</a></li><li><a href="two.xhtml#lamp">3</a></li></ol></nav>`;
    const { opened, read } = epub({ ...SAMPLE_EPUB, "OEBPS/nav.xhtml": nav.replace("</body>", `${list}</body>`) });
    const book = await opened;
    read.mockClear();
    const pages = await book.pages(never);
    expect(pages).toMatchObject({ approximate: false, last: "3" });
    expect(pages?.find("IX")).toEqual({ page: "ix", target: "OEBPS/one.xhtml#c1" });
    expect(read).not.toHaveBeenCalled();
  });

  it("do not exist in a fixed layout, and the count stops when the book closes", async () => {
    const opf = SAMPLE_EPUB["OEBPS/content.opf"] ?? "";
    const fixed = opf.replace("</metadata>", `<meta property="rendition:layout">pre-paginated</meta></metadata>`);
    expect(await (await epub({ ...SAMPLE_EPUB, "OEBPS/content.opf": fixed }).opened).pages(never)).toBeNull();

    const { opened, read } = epub(SAMPLE_EPUB);
    const book = await opened;
    read.mockClear();
    expect(await book.pages(() => true)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("of a TXT count the whole file", async () => {
    const backend = { readBookFile: async () => new TextEncoder().encode("a".repeat(3001)).buffer } as unknown as Backend;
    const pages = await (await openText(backend, book, new BlobUrls())).pages(never);
    expect(pages).toMatchObject({ approximate: true, last: "3" });
    expect(pages?.find("3")?.target).toEqual({ segment: 0, offset: 3000 });
  });
});
