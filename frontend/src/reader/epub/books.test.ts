import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Backend, BookSummary } from "../../contracts";
import { BlobUrls, openText } from "./books";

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
