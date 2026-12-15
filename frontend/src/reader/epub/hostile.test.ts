import { JSDOM } from "jsdom";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Backend } from "../../contracts";
import fixedLayout from "../../vendor/foliate-js/fixed-layout.js?raw";
import paginator from "../../vendor/foliate-js/paginator.js?raw";
import { BlobUrls, openEpub } from "./books";
import { bytesOf, HOSTILE_FILES } from "./fixtures/hostile";

// The three locks of T10: the sandbox without scripts and the CSP work only in a
// real WebView (checked by hand, see the PR); here run the parts a test can
// reach: the sandbox flags in the foliate patch and the cleaning, end to end.

const blobs = new Map<string, Blob>();
const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
beforeAll(() => {
  URL.createObjectURL = (blob: Blob | MediaSource) => {
    const url = `blob:test/${blobs.size}`;
    blobs.set(url, blob as Blob);
    return url;
  };
  URL.revokeObjectURL = () => {};
});
afterAll(() => {
  URL.createObjectURL = original.create;
  URL.revokeObjectURL = original.revoke;
});

const backend = {
  listBookFiles: async () => Object.entries(HOSTILE_FILES).map(([path, text]) => ({ path, size: text.length })),
  readBookFile: async (_id: string, path: string) => bytesOf(HOSTILE_FILES[path] ?? ""),
} as unknown as Backend;

interface Page {
  name: string;
  type: string;
  markup: string;
}

/** Opens the fixture as the reader does and returns every page and file it turned into a `blob:`. */
async function cleanedBook(): Promise<{ pages: Page[]; everything: string[] }> {
  blobs.clear();
  const book = (await openEpub(backend, "hostile", new BlobUrls())).book as unknown as {
    sections: { id: string; load(): Promise<string> }[];
  };
  const pages: Page[] = [];
  for (const section of book.sections) {
    const blob = blobs.get(await section.load()) as Blob;
    pages.push({ name: section.id, type: blob.type, markup: await blob.text() });
  }
  const everything = await Promise.all(Array.from(blobs.values(), (blob) => blob.text()));
  return { pages, everything };
}

/** Shows a page in jsdom with scripts ON, an IPC spy and the app window as its parent. */
function run({ markup, type }: Page) {
  const invoke = vi.fn();
  const dom = new JSDOM(markup, {
    runScripts: "dangerously",
    contentType: type === "image/svg+xml" ? "image/svg+xml" : type.includes("xhtml") ? "application/xhtml+xml" : "text/html",
    beforeParse(window) {
      Object.assign(window, { __TAURI_INTERNALS__: { invoke } });
    },
  });
  const { window } = dom;
  for (const el of window.document.querySelectorAll("*")) {
    for (const name of ["mouseover", "toggle", "load", "error"]) el.dispatchEvent(new window.Event(name));
    el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  }
  return { invoke, ran: (window as unknown as { hostileRan?: boolean }).hostileRan === true };
}

describe("hostile book", () => {
  it("the foliate patch keeps the book frame without scripts", () => {
    for (const source of [paginator, fixedLayout]) {
      const sandboxes = Array.from(source.matchAll(/setAttribute\('sandbox', '([^']*)'\)/g), (match) => match[1]);
      expect(sandboxes).toEqual(["allow-same-origin"]);
    }
  });

  it("the test harness does catch scripts in the untouched pages", async () => {
    const untouched = { name: "one", type: "application/xhtml+xml", markup: HOSTILE_FILES["OEBPS/one.xhtml"] as string };
    const result = run(untouched);
    expect(result.ran).toBe(true);
    expect(result.invoke).toHaveBeenCalledWith("hostile_book");
  });

  it("no script from the book runs and nothing reaches the IPC, even with scripts turned on", async () => {
    const { pages } = await cleanedBook();
    expect(pages.map((page) => page.name)).toEqual(["OEBPS/one.xhtml", "OEBPS/two.html", "OEBPS/three.svg"]);
    for (const page of pages) {
      const { invoke, ran } = run(page);
      expect({ page: page.name, ran, calls: invoke.mock.calls.length }).toEqual({ page: page.name, ran: false, calls: 0 });
    }
  });

  it("no attack code and no remote address survives in anything the book loads", async () => {
    const { everything } = await cleanedBook();
    expect(everything.length).toBeGreaterThan(3);
    for (const content of everything) {
      expect(content).not.toContain("hostile_book");
      expect(content).not.toContain("tracker.invalid");
    }
  });

  it("the book's script file is never loaded", async () => {
    const read = vi.spyOn(backend, "readBookFile");
    await cleanedBook();
    expect(read.mock.calls.map(([, path]) => path)).not.toContain("OEBPS/evil.js");
  });
});
