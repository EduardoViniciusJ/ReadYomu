// Development only: main.tsx loads this behind `import.meta.env.DEV`, so no
// production build has it. Open http://127.0.0.1:1420/?book=epub (or txt,
// hostile, or the address of a .epub/.txt file the dev server serves).
import type { Backend, BookFormat, BookSummary, ReadingPosition, SearchHit } from "../contracts";
import { HOSTILE_FILES } from "../reader/epub/fixtures/hostile";
import { sampleBackend } from "./sampleBackend";
import { SAMPLE_EPUB, SAMPLE_TXT } from "./sampleBooks";
import { unzip } from "./unzip";

const encode = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const asFiles = (texts: Record<string, string>) => new Map(Object.entries(texts).map(([path, text]) => [path, encode(text)]));

async function filesOf(param: string): Promise<{ format: BookFormat; files: Map<string, ArrayBuffer> }> {
  if (param === "epub") return { format: "epub", files: asFiles(SAMPLE_EPUB) };
  if (param === "hostile") return { format: "epub", files: asFiles(HOSTILE_FILES) };
  if (param === "txt") return { format: "txt", files: new Map([["", encode(SAMPLE_TXT)]]) };
  const data = await (await fetch(param)).arrayBuffer();
  if (param.toLowerCase().endsWith(".txt")) return { format: "txt", files: new Map([["", data]]) };
  return { format: "epub", files: await unzip(data) };
}

/** The text of each segment, close enough to what Rust extracts. */
function segmentsOf(format: BookFormat, files: Map<string, ArrayBuffer>): string[] {
  const read = (path: string) => new TextDecoder().decode(files.get(path));
  if (format === "txt") return [read("")];
  const parse = (path: string) => new DOMParser().parseFromString(read(path), "application/xml");
  const opf = Array.from(files.keys()).find((path) => path.endsWith(".opf")) ?? "";
  const folder = opf.slice(0, opf.lastIndexOf("/") + 1);
  const contents = parse(opf);
  return Array.from(contents.querySelectorAll("itemref"), (entry) => {
    const href = contents.querySelector(`item[id="${entry.getAttribute("idref")}"]`)?.getAttribute("href");
    return (href && parse(folder + href).querySelector("body")?.textContent) || "";
  });
}

/** Plain search; the real one also ignores accents and works in pages. */
function find(segments: string[], query: string): SearchHit[] {
  const snippet = (text: string, start: number, end: number) => ({
    before: text.slice(Math.max(start - 40, 0), start),
    match: text.slice(start, end),
    after: text.slice(end, end + 40),
  });
  return segments.flatMap((text, segment) =>
    Array.from(text.toLowerCase().matchAll(new RegExp(query.toLowerCase(), "g")), ({ index }) => ({
      locator: { segment, offset: index },
      snippet: snippet(text, index, index + query.length),
    })),
  );
}

/** A backend with one book; positions survive a reload, to check that the reader returns to its place. */
export async function sampleReader(param: string): Promise<{ backend: Backend; startBook: BookSummary }> {
  const { format, files } = await filesOf(param);
  const key = `readyomu-dev-position:${param}`;
  const book: BookSummary = {
    id: param,
    title: decodeURIComponent(param.split("/").pop() ?? param),
    author: null,
    language: "en",
    format,
    status: "reading",
    progress: 0,
    lastOpenedAt: null,
    importedAt: 0,
    pageCount: null,
  };
  const backend: Backend = {
    ...sampleBackend(0),
    listBooks: async () => [book],
    listBookFiles: async () =>
      format === "txt" ? [] : Array.from(files, ([path, data]) => ({ path, size: data.byteLength })),
    readBookFile: async (_id, path) => {
      const data = files.get(path);
      if (!data) throw { code: "book_file_not_found" };
      return data.slice(0);
    },
    getReadingPosition: async () => JSON.parse(localStorage.getItem(key) ?? "null") as ReadingPosition | null,
    searchBook: async (_id, query) => ({ hits: find(segmentsOf(format, files), query), nextCursor: null }),
    saveReadingPosition: async (_id, position) => localStorage.setItem(key, JSON.stringify(position)),
  };
  return { backend, startBook: book };
}
